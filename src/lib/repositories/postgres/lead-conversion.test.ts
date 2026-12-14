import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, clientQuery, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  clientQuery: vi.fn(),
  release: vi.fn(),
}));

vi.mock("./connection", () => ({
  getPostgresPool: () => ({ connect }),
}));

import { convertLead } from "./lead-conversion";

function leadRecord(
  status: string,
  disqualificationReason: string | null = null,
) {
  return {
    id: "lead-1",
    status,
    disqualification_reason: disqualificationReason,
    company_name: "Empresa de Teste Ltda.",
    contact_first_name: "Pessoa",
    contact_last_name: "Teste",
    contact_email: "pessoa@example.com",
    budget: "250000.00",
    contact_history: "Anotação do Lead",
    identified_pain: "Dor do Lead",
    desired_solution: "Solução do Lead",
    contact_same_address: 0,
    industry_id: null,
    segment_id: null,
    lead_source_id: null,
    city_id: null,
    country_id: null,
    contact_city_id: null,
    contact_country_id: null,
    contact_job_title_id: null,
  };
}

beforeEach(() => {
  connect.mockReset();
  clientQuery.mockReset();
  release.mockReset();
  connect.mockResolvedValue({ query: clientQuery, release });
});

describe("convertLead (PostgreSQL) sem banco real", () => {
  it("preserva lead_contacts, criando só o contato legado da empresa na conversão", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads")) return { rows: [leadRecord("Novo")] };
      if (sql.includes("UPDATE leads")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    });
    const result = await convertLead("lead-1", { name: "Projeto" });
    const inserted = clientQuery.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO contacts"));
    expect(inserted).toHaveLength(1);
    expect(inserted[0][1][1]).toBe(result?.company_id);
    expect(inserted[0][1][2]).toBe("Pessoa Teste");
    expect(clientQuery.mock.calls.some(([sql]) => String(sql).includes("lead_contacts"))).toBe(false);
    expect(clientQuery).toHaveBeenCalledWith("COMMIT");
  });

  it("faz rollback ao falhar depois de inserir o contato legado, sem tocar nos contatos do Lead", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads")) return { rows: [leadRecord("Novo")] };
      if (sql.includes("INSERT INTO lead_status_history")) throw new Error("Falha de histórico");
      if (sql.includes("UPDATE leads")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    });
    await expect(convertLead("lead-1", { name: "Projeto" })).rejects.toThrow("Falha de histórico");
    expect(clientQuery.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO contacts"))).toBe(true);
    expect(clientQuery.mock.calls.some(([sql]) => String(sql).includes("lead_contacts"))).toBe(false);
    expect(clientQuery).toHaveBeenCalledWith("ROLLBACK");
    expect(clientQuery.mock.calls.some(([sql]) => sql === "COMMIT")).toBe(false);
    expect(release).toHaveBeenCalledOnce();
  });
  it.each([
    ["Site", "Site", "Site"],
    ["Outro", "indicação local", "Outro — indicação local"],
    ["Outro", null, "Outro"],
  ])(
    "grava origem %s com detalhe %s sem duplicar",
    async (source, detail, expected) => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql.includes("SELECT * FROM leads"))
          return {
            rows: [
              {
                ...leadRecord("Novo"),
                lead_source_id: "source-1",
                lead_source_other: detail,
              },
            ],
          };
        if (sql.includes("SELECT name FROM lead_sources"))
          return { rows: [{ name: source }] };
        if (sql.includes("UPDATE leads")) return { rowCount: 1, rows: [] };
        return { rows: [], rowCount: 1 };
      });
      await convertLead("lead-1", { name: "Projeto" });
      const companyCall = clientQuery.mock.calls.find(([sql]) =>
        String(sql).includes("INSERT INTO companies"),
      );
      expect(companyCall?.[1][14]).toBe(expected);
      expect(companyCall?.[1][18]).toBeUndefined();
    },
  );

  it("converte um lead Novo e grava a transição no histórico", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads")) {
        return { rows: [leadRecord("Novo")] };
      }
      if (sql.includes("UPDATE leads")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    });

    const result = await convertLead("lead-1", { name: "Oportunidade" });

    expect(result).toMatchObject({
      company_id: expect.any(String),
      contact_id: expect.any(String),
      opportunity_id: expect.any(String),
    });
    const opportunityCall = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO opportunities"),
    );
    const columns = String(opportunityCall?.[0])
      .split("VALUES")[0]
      .split("INSERT INTO opportunities (")[1]
      .replace(")", "")
      .split(", ")
      .map((column) => column.trim());
    const values = Object.fromEntries(
      columns.map((column, index) => [column, opportunityCall?.[1][index]]),
    );
    expect(values).toMatchObject({
      name: "Oportunidade",
      value: null,
      project_hours: null,
      budget: null,
      budget_currency: null,
      notes: null,
      customer_need: null,
      offered_solution: null,
      currency: "BRL",
      status: "Em andamento",
    });
    const historyCall = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO lead_status_history"),
    );
    expect(historyCall?.[1]).toEqual([
      expect.any(String),
      "lead-1",
      "Novo",
      expect.any(String),
      null,
    ]);
    expect(release).toHaveBeenCalledOnce();
  });

  it("grava valor e horas informados mesmo quando o Lead tem budget", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads"))
        return { rows: [leadRecord("Novo")] };
      if (sql.includes("UPDATE leads")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    });
    await convertLead("lead-1", {
      name: "Projeto",
      value: "1234.56",
      project_hours: "0",
    });
    const call = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO opportunities"),
    );
    expect(call?.[1]).toContain("1234.56");
    expect(call?.[1]).toContain("0");
    expect(call?.[1]).not.toContain("250000.00");
  });

  it("preserva snapshot do motivo ao converter lead desqualificado", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads")) {
        return { rows: [leadRecord("Desqualificado", "Prazo")] };
      }
      if (sql.includes("UPDATE leads")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    });

    await expect(
      convertLead("lead-1", { name: "Oportunidade" }),
    ).resolves.toMatchObject({ opportunity_id: expect.any(String) });

    const historyCall = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO lead_status_history"),
    );
    expect(historyCall?.[1]).toEqual([
      expect.any(String),
      "lead-1",
      "Desqualificado",
      expect.any(String),
      "Prazo",
    ]);
  });

  it("retorna null para lead ausente ou já Qualificado", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads")) return { rows: [] };
      return { rows: [], rowCount: 1 };
    });
    await expect(
      convertLead("missing", { name: "Oportunidade" }),
    ).resolves.toBeNull();

    clientQuery.mockReset();
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT * FROM leads")) {
        return { rows: [leadRecord("Qualificado")] };
      }
      return { rows: [], rowCount: 1 };
    });
    await expect(
      convertLead("lead-1", { name: "Oportunidade" }),
    ).resolves.toBeNull();
  });
});
