import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import { createCompany } from "./repositories/companies";
import { deactivateContact } from "./repositories/contacts";
import { createOpportunity } from "./repositories/opportunities";
import {
  getDashboardData,
  getDashboardRepository,
} from "./repositories/dashboard";
import {
  getDashboardMetrics,
  type DashboardMetricRow,
} from "./dashboard-metrics";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
  );
}

function runMetrics() {
  return getDashboardMetrics((sql) => ({
    rows: [getDb().prepare(sql).get() as DashboardMetricRow],
  }));
}

beforeEach(cleanTables);

describe("consultas do painel no SQLite", () => {
  it("preserva centavos por registro, moedas e exclusão de encerradas na consulta real", async () => {
    const company = await createCompany({
      company_name: "Painel Sintético",
      contacts: [{ full_name: "Contato Sintético" }],
    });
    const contactId = (getDb().prepare("SELECT id FROM contacts WHERE company_id = ?")
      .get(company.id) as { id: string }).id;
    for (const [id, value, currency, status] of [
      ["tiny-1", "0.005", "BRL", "Em andamento"],
      ["tiny-2", "0.005", "BRL", "Em andamento"],
      ["dollar", "0.20", "USD", "Proposta"],
      ["euro", "1", "EUR", "Desenvolvimento"],
      ["peso", "10.009", "PES", "Em andamento"],
      ["won", "9999.99", "BRL", "Ganha"],
    ]) {
      getDb().prepare(
        "INSERT INTO opportunities (id, name, company_id, contact_id, value, currency, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(id, `Oportunidade ${id}`, company.id, contactId, value, currency, status);
    }
    expect((await runMetrics()).openValueByCurrency).toEqual({
      BRL: "0.02", USD: "0.20", EUR: "1.00", PES: "10.01",
    });
  });
  it("conta e agrega valores de oportunidades abertas por moeda", async () => {
    const company = await createCompany({
      company_name: "Painel Ltda.",
      contacts: [{ full_name: "Contato Painel", is_primary: true }],
    });
    const contactId = (
      getDb()
        .prepare("SELECT id FROM contacts WHERE company_id = ?")
        .get(company.id) as { id: string }
    ).id;

    await createOpportunity({
      name: "Aberta BRL",
      company_id: company.id,
      contact_id: contactId,
      value: "1000.10",
    });
    await createOpportunity({
      name: "Aberta USD",
      company_id: company.id,
      contact_id: contactId,
      value: "200.20",
      currency: "USD",
    });
    await createOpportunity({
      name: "Ganha fora do somatório",
      company_id: company.id,
      contact_id: contactId,
      value: "9999.99",
      status: "Ganha",
    });
    await createOpportunity({
      name: "Sem valor",
      company_id: company.id,
      contact_id: contactId,
    });

    const metrics = await runMetrics();

    expect(metrics).toEqual({
      contactsCount: 1,
      opportunitiesCount: 4,
      openOpportunitiesCount: 3,
      conversionRate: 100,
      openValueByCurrency: { BRL: "1000.10", USD: "200.20" },
    });
  });

  it("conta apenas contatos ativos no painel", async () => {
    const company = await createCompany({
      company_name: "Painel Soft Delete Ltda.",
      contacts: [
        { full_name: "Contato Ativo", is_primary: true },
        { full_name: "Contato Inativo" },
      ],
    });
    const inactive = getDb()
      .prepare("SELECT id FROM contacts WHERE company_id = ? AND full_name = ?")
      .get(company.id, "Contato Inativo") as { id: string };
    await deactivateContact(inactive.id);

    const metrics = await runMetrics();

    expect(metrics.contactsCount).toBe(1);
  });

  it("retorna zeros e mapa vazio em banco vazio", async () => {
    const metrics = await runMetrics();

    expect(metrics).toEqual({
      contactsCount: 0,
      opportunitiesCount: 0,
      openOpportunitiesCount: 0,
      conversionRate: 0,
      openValueByCurrency: {},
    });
  });

  it("fornece métricas e oportunidades pela fronteira do repositório", async () => {
    const company = await createCompany({
      company_name: "Contrato Ltda.",
      contacts: [{ full_name: "Contato Contrato", is_primary: true }],
    });
    const contactId = (
      getDb()
        .prepare("SELECT id FROM contacts WHERE company_id = ?")
        .get(company.id) as { id: string }
    ).id;
    await createOpportunity({
      name: "Contrato recente",
      company_id: company.id,
      contact_id: contactId,
      value: "321.45",
    });

    await expect(getDashboardData()).resolves.toEqual({
      opportunities: [
        expect.objectContaining({
          name: "Contrato recente",
          company_name: "Contrato Ltda.",
          contact_name: "Contato Contrato",
          value: "321.45",
        }),
      ],
      metrics: {
        contactsCount: 1,
        opportunitiesCount: 1,
        openOpportunitiesCount: 1,
        conversionRate: 0,
        openValueByCurrency: { BRL: "321.45" },
      },
    });
  });

  it("propaga falha do repositório", async () => {
    const failure = new Error("Falha ao ler oportunidades");
    const prepare = vi.spyOn(getDb(), "prepare").mockImplementation(() => {
      throw failure;
    });

    await expect(getDashboardData()).rejects.toBe(failure);

    prepare.mockRestore();
  });

  it("lista oportunidades recentes com empresa e contato", async () => {
    const company = await createCompany({
      company_name: "Recentes Ltda.",
      contacts: [{ full_name: "Contato Recente" }],
    });
    const contactId = (
      getDb()
        .prepare("SELECT id FROM contacts WHERE company_id = ?")
        .get(company.id) as { id: string }
    ).id;
    await createOpportunity({
      name: "Oportunidade Recente",
      company_id: company.id,
      contact_id: contactId,
      value: "1200.00",
    });

    const rows = await getDashboardRepository().getRecentOpportunities();

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Oportunidade Recente",
      company_name: "Recentes Ltda.",
      contact_name: "Contato Recente",
      status: "Em andamento",
      value: "1200.00",
      currency: "BRL",
    });
    expect(typeof rows[0].updated_at).toBe("string");
  });
});
