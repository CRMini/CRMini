import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import { createCompany, deactivateCompany } from "./companies";
import {
  createOpportunityOption,
  changeOpportunityStatus,
  createOpportunity,
  getOpportunity,
  listOpportunityOptions,
  listOpportunities,
  listOpportunitySummaries,
  updateOpportunity,
} from "./opportunities";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM opportunities; DELETE FROM opportunity_options; DELETE FROM contacts; DELETE FROM companies;",
  );
}

let companyId: string;
let contactId: string;
let otherClientId: string;
let otherContactId: string;

beforeEach(async () => {
  cleanTables();
  const client = await createCompany({
    company_name: "Empresa Base Ltda.",
    contacts: [{ full_name: "Contato Base", is_primary: true }],
  });
  companyId = client.id;
  const other = await createCompany({
    company_name: "Outra Empresa S.A.",
    contacts: [{ full_name: "Outro Contato" }],
  });
  otherClientId = other.id;
  contactId = (
    getDb()
      .prepare("SELECT id FROM contacts WHERE company_id = ?")
      .get(companyId) as { id: string }
  ).id;
  otherContactId = (
    getDb()
      .prepare("SELECT id FROM contacts WHERE company_id = ?")
      .get(otherClientId) as { id: string }
  ).id;
});

const baseOpportunity = () => ({
  name: "Projeto de Integração",
  company_id: companyId,
  contact_id: contactId,
  value: "48000.50",
  budget: 55000,
  project_hours: "320",
  opened_at: "2026-10-01",
  expected_close_at: "",
});

describe("catálogo de oportunidades", () => {
  it("persiste opções não vinculadas e inclui valores legados sem duplicar", async () => {
    expect(await createOpportunityOption("technology", "Tecnologia nova")).toBe("Tecnologia nova");
    expect(await createOpportunityOption("service_type", "Serviço novo")).toBe("Serviço novo");
    expect(await createOpportunityOption("technology", "Tecnologia nova")).toBeNull();
    await createOpportunity({ ...baseOpportunity(), technology: "Tecnologia legada", service_type: "Serviço legado" });
    expect(await createOpportunityOption("technology", "Tecnologia legada")).toBeNull();
    expect(await listOpportunityOptions()).toEqual({
      technology: ["Tecnologia legada", "Tecnologia nova"],
      service_type: ["Serviço legado", "Serviço novo"],
    });
  });
});

describe("createOpportunity", () => {
  it("cria com valores padrão e preserva decimais como texto exato", async () => {
    const created = (await createOpportunity(baseOpportunity())) as Record<
      string,
      unknown
    >;

    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.status).toBe("Em andamento");
    expect(created.currency).toBe("BRL");
    expect(created.opened_at).toBe("2026-10-01");
    // number 55000 é normalizado para texto; string "48000.50" é preservada.
    expect(created.value).toBe("48000.50");
    expect(created.budget).toBe("55000");
    expect(created.project_hours).toBe("320");
    expect(created.expected_close_at).toBeNull();
    expect(created.loss_reason).toBeNull();
    expect(created.recurring_revenue).toBe(0);
  });

  it("grava receita recorrente e preserva o valor quando ausente na edição", async () => {
    const created = await createOpportunity({ ...baseOpportunity(), recurring_revenue: 1 });
    expect(created?.recurring_revenue).toBe(1);
    const updated = await updateOpportunity(created!.id, {
      name: "Projeto revisado",
      company_id: companyId,
      contact_id: contactId,
    });
    expect(updated?.recurring_revenue).toBe(1);
    expect((await updateOpportunity(created!.id, {
      company_id: companyId,
      contact_id: contactId,
      recurring_revenue: 0,
    }))?.recurring_revenue).toBe(0);
    await expect(createOpportunity({ ...baseOpportunity(), recurring_revenue: 2 })).rejects.toThrow(/recurring_revenue/);
  });

  it("usa a data civil atual como abertura padrão", async () => {
    const { opened_at, ...withoutOpenedAt } = baseOpportunity();
    const created = (await createOpportunity(withoutOpenedAt)) as Record<
      string,
      unknown
    >;

    expect(created.opened_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("retorna null quando o cliente está desativado", async () => {
    await deactivateCompany(companyId);
    expect(await createOpportunity(baseOpportunity())).toBeNull();
  });

  it("retorna null quando o contato pertence a outro cliente", async () => {
    const created = await createOpportunity({
      ...baseOpportunity(),
      contact_id: otherContactId,
    });
    expect(created).toBeNull();
  });

  it("rejeita status Perdida sem motivo pela constraint do schema", async () => {
    await expect(
      createOpportunity({ ...baseOpportunity(), status: "Perdida" }),
    ).rejects.toThrow(/loss_reason/);
  });

  it("rejeita valores negativos e moeda inválida pelo schema", async () => {
    await expect(
      createOpportunity({ ...baseOpportunity(), value: "-1" }),
    ).rejects.toThrow(/nonnegative/);
    await expect(
      createOpportunity({ ...baseOpportunity(), currency: "GBP" }),
    ).rejects.toThrow(/currency/);
  });
});

describe("changeOpportunityStatus", () => {
  it("altera status e motivo de perda, e retorna null para inexistente", async () => {
    const created = (await createOpportunity(baseOpportunity())) as Record<
      string,
      unknown
    >;

    const updated = await changeOpportunityStatus(
      created.id as string,
      "Perdida",
      "Preço",
    );
    expect(updated).toMatchObject({ id: created.id });

    const stored = getDb()
      .prepare("SELECT status, loss_reason FROM opportunities WHERE id = ?")
      .get(created.id);
    expect(stored).toEqual({ status: "Perdida", loss_reason: "Preço" });

    expect(
      await changeOpportunityStatus(
        "00000000-0000-4000-8000-000000000000",
        "Ganha",
        null,
      ),
    ).toBeNull();
  });
});

describe("updateOpportunity", () => {
  it("atualiza campos informados e preserva os demais", async () => {
    const created = (await createOpportunity(baseOpportunity())) as Record<
      string,
      unknown
    >;

    const updated = (await updateOpportunity(created.id as string, {
      name: "Projeto Renomeado",
      company_id: companyId,
      contact_id: contactId,
      status: "Proposta",
      expected_close_at: "",
    })) as Record<string, unknown>;

    expect(updated.name).toBe("Projeto Renomeado");
    expect(updated.status).toBe("Proposta");
    expect(updated.expected_close_at).toBeNull();
    expect(updated.value).toBe("48000.50");
  });

  it("retorna null quando a associação cliente/contato é inválida", async () => {
    const created = (await createOpportunity(baseOpportunity())) as Record<
      string,
      unknown
    >;

    const updated = await updateOpportunity(created.id as string, {
      name: "Tentativa",
      company_id: otherClientId,
      contact_id: contactId,
    });
    expect(updated).toBeNull();
  });
});

describe("getOpportunity", () => {
  it("retorna a oportunidade com cliente e contato resolvidos", async () => {
    const created = (await createOpportunity(baseOpportunity())) as Record<
      string,
      unknown
    >;

    const found = await getOpportunity(String(created.id));

    expect(found).toMatchObject({
      id: created.id,
      company_name: "Empresa Base Ltda.",
      contact_name: "Contato Base",
      value: "48000.50",
    });
  });

  it("retorna null quando a oportunidade não existe", async () => {
    expect(
      await getOpportunity("00000000-0000-4000-8000-000000000000"),
    ).toBeNull();
  });
});

describe("listOpportunities", () => {
  it("busca texto ignorando acentos e caixa", async () => {
    await createCompany({
      company_name: "São Paulo Ltda.",
      contacts: [{ full_name: "José Silva" }],
    }).then(async (client) => {
      const id = (
        getDb()
          .prepare("SELECT id FROM contacts WHERE company_id = ?")
          .get(client.id) as { id: string }
      ).id;
      await createOpportunity({
        ...baseOpportunity(),
        name: "Projeto São Paulo",
        company_id: client.id,
        contact_id: id,
      });
    });
    expect(await listOpportunities("JOSÉ", null, null)).toHaveLength(1);
    expect(await listOpportunities("sao paulo", null, null)).toHaveLength(1);
  });

  it("filtra por texto, cliente e status", async () => {
    await createOpportunity(baseOpportunity());
    await createOpportunity({
      ...baseOpportunity(),
      name: "E-commerce Novo",
      company_id: otherClientId,
      contact_id: otherContactId,
      status: "Proposta",
    });

    const all = (await listOpportunities(null, null, null)) as unknown[];
    expect(all).toHaveLength(2);

    const byQuery = (await listOpportunities(
      "e-commerce",
      null,
      null,
    )) as Record<string, unknown>[];
    expect(byQuery).toHaveLength(1);
    expect(byQuery[0].company_name).toBe("Outra Empresa S.A.");
    expect(byQuery[0].contact_name).toBe("Outro Contato");

    const byClient = (await listOpportunities(
      null,
      companyId,
      null,
    )) as unknown[];
    expect(byClient).toHaveLength(1);

    const byStatus = (await listOpportunities(
      null,
      null,
      "Proposta",
    )) as unknown[];
    expect(byStatus).toHaveLength(1);
  });
});

describe("listOpportunitySummaries", () => {
  it("pagina oportunidades no SQL, desempata por ID e não envia campos de edição", async () => {
    const db = getDb();
    const ids: string[] = [];
    for (let i = 0; i < 27; i++) {
      const row = await createOpportunity({
        ...baseOpportunity(), name: `Projeto ${i}`, notes: "Nota privada",
        expected_close_at: "2026-11-01", status: "Proposta",
      });
      ids.push(row!.id);
      db.prepare("UPDATE opportunities SET created_at = ? WHERE id = ?")
        .run("2026-10-01T00:00:00.000Z", row!.id);
    }
    const sortedIds = [...ids].sort().reverse();
    const first = await listOpportunitySummaries(null, null, "Proposta", {
      limit: 26, offset: 0, sort: "asc",
    });
    const last = await listOpportunitySummaries(null, null, "Proposta", {
      limit: 26, offset: 25, sort: "asc",
    });
    expect(first.map((row) => row.id)).toEqual(sortedIds.slice(0, 26));
    expect(last.map((row) => row.id)).toEqual(sortedIds.slice(25));
    expect(first[0]).toMatchObject({ company_id: companyId, contact_id: contactId, contact_name: "Contato Base" });
    expect(first[0]).not.toHaveProperty("notes");
    expect(first[0]).not.toHaveProperty("customer_need");
    expect(await listOpportunitySummaries(null, otherClientId, "Proposta", {
      limit: 26, offset: 0, sort: "asc",
    })).toEqual([]);
  });

  it("ordena datas previstas e coloca ausentes por último nas duas direções", async () => {
    const early = (await createOpportunity({ ...baseOpportunity(), name: "Primeiro", expected_close_at: "2026-11-01" }))!;
    const late = (await createOpportunity({ ...baseOpportunity(), name: "Último", expected_close_at: "2026-12-01" }))!;
    const missing = (await createOpportunity({ ...baseOpportunity(), name: "Sem previsão" }))!;
    const range = { limit: 25, offset: 0, sort: "asc" as const };
    expect((await listOpportunitySummaries(null, null, null, range)).map((row) => row.id))
      .toEqual([early.id, late.id, missing.id]);
    expect((await listOpportunitySummaries(null, null, null, { ...range, sort: "desc" })).map((row) => row.id))
      .toEqual([late.id, early.id, missing.id]);
  });

  it("filtra por nome de oportunidade, empresa e contato sem diferenciar acentos", async () => {
    const row = (await createOpportunity({ ...baseOpportunity(), name: "Projeto São Paulo", status: "Proposta" }))!;
    const range = { limit: 26, offset: 0, sort: "asc" as const };
    expect((await listOpportunitySummaries("sao paulo", null, "Proposta", range)).map((item) => item.id)).toEqual([row.id]);
    expect((await listOpportunitySummaries("contato base", companyId, "Proposta", range)).map((item) => item.id)).toEqual([row.id]);
    expect((await listOpportunitySummaries("empresa base", companyId, "Proposta", range)).map((item) => item.id)).toEqual([row.id]);
    expect(await listOpportunitySummaries("inexistente", companyId, "Proposta", range)).toEqual([]);
    expect(await listOpportunitySummaries(null, companyId, "Ganha", range)).toEqual([]);
  });
});

describe("integridade referencial", () => {
  it("impede excluir cliente com oportunidade vinculada", async () => {
    await createOpportunity(baseOpportunity());

    expect(() =>
      getDb().prepare("DELETE FROM companies WHERE id = ?").run(companyId),
    ).toThrow(/FOREIGN KEY/);
  });
});
