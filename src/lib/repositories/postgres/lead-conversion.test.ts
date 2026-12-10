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
