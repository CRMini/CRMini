import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type {
  CompaniesRepository,
  ContactsRepository,
  DashboardRepository,
  OpportunitiesRepository,
} from "../contracts";

// Teste real contra PostgreSQL, executado somente quando a variável aponta para
// um banco descartável. Exemplo:
//   CRM_TEST_POSTGRES_URL=postgres://test:test@127.0.0.1:55432/crm_test \
//     npx vitest run src/lib/repositories/postgres/dashboard.integration.test.ts
const testUrl = process.env.CRM_TEST_POSTGRES_URL;
const schemaFile = path.join(
  process.cwd(),
  "database",
  "postgresql",
  "init.sql",
);

describe.runIf(Boolean(testUrl))("dashboard no PostgreSQL real", () => {
  let client: Client;
  let repo: DashboardRepository;
  let companiesRepo: CompaniesRepository;
  let contactsRepo: ContactsRepository;
  let opportunitiesRepo: OpportunitiesRepository;

  beforeAll(async () => {
    process.env.CRM_POSTGRES_URL = testUrl;
    client = new Client({ connectionString: testUrl });
    await client.connect();
    await client.query(fs.readFileSync(schemaFile, "utf8"));
    repo = (await import("./dashboard")).postgresDashboardRepository;
    companiesRepo = (await import("./companies")).postgresCompaniesRepository;
    contactsRepo = (await import("./contacts")).postgresContactsRepository;
    opportunitiesRepo = (await import("./opportunities"))
      .postgresOpportunitiesRepository;
  });

  beforeEach(async () => {
    await client.query(
      "DELETE FROM events; DELETE FROM tasks; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
    );
  });

  afterAll(async () => {
    await client?.end();
    const globalForPostgres = globalThis as unknown as {
      crmPostgresPool?: { end(): Promise<void> };
    };
    await globalForPostgres.crmPostgresPool?.end();
    delete globalForPostgres.crmPostgresPool;
    delete process.env.CRM_POSTGRES_URL;
  });

  async function createCompany(
    companyName: string,
    contactNames: string[] = ["Contato Painel"],
  ): Promise<{ companyId: string; contactId: string }> {
    const created = await companiesRepo.createCompany({
      company_name: companyName,
      contacts: contactNames.map((full_name, index) => ({
        full_name,
        is_primary: index === 0,
      })),
    });
    const { rows } = await client.query<{ id: string }>(
      "SELECT id FROM contacts WHERE company_id = $1 AND is_primary = 1",
      [created.id],
    );
    return { companyId: created.id, contactId: rows[0].id };
  }

  async function createOpportunityFor(
    companyId: string,
    contactId: string,
    body: Record<string, unknown> = {},
  ): Promise<Record<string, any>> {
    return (await opportunitiesRepo.createOpportunity({
      name: "Oportunidade",
      company_id: companyId,
      contact_id: contactId,
      ...body,
    })) as Record<string, any>;
  }

  describe("getMetrics", () => {
    it("preserva arredondamento por linha e separa moedas (banco descartável)", async () => {
      const { companyId, contactId } = await createCompany("Empresa Sintética");
      for (const [value, currency] of [
        ["0.005", "BRL"], ["0.005", "BRL"],
        ["0.20", "USD"], ["1", "EUR"], ["10.009", "PES"],
      ]) {
        await createOpportunityFor(companyId, contactId, { value, currency });
      }
      await createOpportunityFor(companyId, contactId, { value: "9999.99", status: "Ganha" });
      expect((await repo.getMetrics()).openValueByCurrency).toEqual({
        BRL: "0.02", USD: "0.20", EUR: "1.00", PES: "10.01",
      });
    });
    it("conta e agrega valores de oportunidades abertas por moeda", async () => {
      const { companyId, contactId } = await createCompany("Painel Ltda.");

      await createOpportunityFor(companyId, contactId, {
        name: "Aberta BRL",
        value: "1000.10",
      });
      await createOpportunityFor(companyId, contactId, {
        name: "Aberta USD",
        value: "200.20",
        currency: "USD",
      });
      await createOpportunityFor(companyId, contactId, {
        name: "Ganha fora do somatório",
        value: "9999.99",
        status: "Ganha",
      });
      await createOpportunityFor(companyId, contactId, { name: "Sem valor" });

      const metrics = await repo.getMetrics();

      expect(metrics).toEqual({
        contactsCount: 1,
        opportunitiesCount: 4,
        openOpportunitiesCount: 3,
        conversionRate: 100,
        openValueByCurrency: { BRL: "1000.10", USD: "200.20" },
      });
    });

    it("conta apenas contatos ativos no painel", async () => {
      const { companyId } = await createCompany("Painel Soft Delete Ltda.", [
        "Contato Ativo",
        "Contato Inativo",
      ]);
      const { rows } = await client.query<{ id: string }>(
        "SELECT id FROM contacts WHERE company_id = $1 AND full_name = $2",
        [companyId, "Contato Inativo"],
      );
      await contactsRepo.deactivateContact(rows[0].id);

      const metrics = await repo.getMetrics();

      expect(metrics.contactsCount).toBe(1);
    });

    it("retorna zeros e mapa vazio em banco vazio", async () => {
      const metrics = await repo.getMetrics();

      expect(metrics).toEqual({
        contactsCount: 0,
        opportunitiesCount: 0,
        openOpportunitiesCount: 0,
        conversionRate: 0,
        openValueByCurrency: {},
      });
    });

    it("calcula taxa de conversão arredondada", async () => {
      const { companyId, contactId } = await createCompany("Conversão Ltda.");

      await createOpportunityFor(companyId, contactId, { status: "Ganha" });
      await createOpportunityFor(companyId, contactId, { status: "Ganha" });
      await createOpportunityFor(companyId, contactId, {
        status: "Perdida",
        loss_reason: "Preço",
      });

      const metrics = await repo.getMetrics();

      expect(metrics.opportunitiesCount).toBe(3);
      expect(metrics.conversionRate).toBe(67);
    });
  });

  describe("getRecentOpportunities", () => {
    it("lista oportunidades recentes com empresa e contato do mesmo cliente", async () => {
      const a = await createCompany("Recentes Ltda.", ["Contato Recente"]);
      const b = await createCompany("Outra S.A.", ["Outro Contato"]);

      const first = await createOpportunityFor(a.companyId, a.contactId, {
        name: "Primeira",
        value: "1200.00",
      });
      const second = await createOpportunityFor(b.companyId, b.contactId, {
        name: "Segunda",
        value: "800.00",
        currency: "USD",
      });
      await client.query(
        "UPDATE opportunities SET created_at = $1 WHERE id = $2",
        ["2026-01-01T00:00:00.000Z", first.id],
      );
      await client.query(
        "UPDATE opportunities SET created_at = $1 WHERE id = $2",
        ["2026-01-02T00:00:00.000Z", second.id],
      );

      const rows = await repo.getRecentOpportunities();

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        name: "Segunda",
        company_name: "Outra S.A.",
        contact_name: "Outro Contato",
        status: "Em andamento",
        value: "800.00",
        currency: "USD",
      });
      expect(typeof rows[0].updated_at).toBe("string");
    });

    it("limita a quatro oportunidades ordenadas por created_at desc", async () => {
      const { companyId, contactId } = await createCompany("Limite Ltda.");

      // created_at explícito e distinto: inserts no mesmo milissegundo empatam
      // e a ordenação "mais recentes" ficaria indefinida.
      for (let index = 1; index <= 5; index += 1) {
        const created = await createOpportunityFor(companyId, contactId, {
          name: `Oportunidade ${index}`,
        });
        await client.query(
          "UPDATE opportunities SET created_at = $1 WHERE id = $2",
          [`2026-01-0${index}T00:00:00.000Z`, created.id],
        );
      }

      const rows = await repo.getRecentOpportunities();

      expect(rows).toHaveLength(4);
      expect(rows[0].name).toBe("Oportunidade 5");
      expect(rows[3].name).toBe("Oportunidade 2");
    });
  });
});
