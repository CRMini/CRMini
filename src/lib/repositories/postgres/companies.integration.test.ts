import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { CompaniesRepository } from "../contracts";

// Teste real contra PostgreSQL, executado somente quando a variável aponta para
// um banco descartável. Exemplo:
//   CRM_TEST_POSTGRES_URL=postgres://test:test@127.0.0.1:55432/crm_test \
//     npx vitest run src/lib/repositories/postgres/companies.integration.test.ts
const testUrl = process.env.CRM_TEST_POSTGRES_URL;
const schemaFile = path.join(
  process.cwd(),
  "database",
  "postgresql",
  "init.sql",
);

const baseClient = {
  company_name: "Empresa Exemplo Ltda.",
  trade_name: "Exemplo",
  industry: "Tecnologia da Informação",
  contacts: [
    {
      full_name: "Ana Souza",
      email: "ana@example.com",
      birthday: "1990-05-10",
      is_primary: true,
    },
    { full_name: "Bruno Lima", job_title: "Gerente" },
  ],
};

describe.runIf(Boolean(testUrl))("companies no PostgreSQL real", () => {
  let client: Client;
  let repo: CompaniesRepository;

  beforeAll(async () => {
    process.env.CRM_POSTGRES_URL = testUrl;
    client = new Client({ connectionString: testUrl });
    await client.connect();
    await client.query(fs.readFileSync(schemaFile, "utf8"));
    repo = (await import("./companies")).postgresCompaniesRepository;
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

  describe("createCompany", () => {
    it("cria cliente com contatos e sem contatos", async () => {
      const withContacts = await repo.createCompany(baseClient);
      expect(withContacts.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(withContacts.is_active).toBe(true);
      expect(withContacts.country).toBe("Brasil");

      const { company: stored, found } = await repo.getCompany(withContacts.id);
      expect(found).toBe(true);
      expect(stored!.company_name).toBe("Empresa Exemplo Ltda.");
      expect(stored!.contacts).toHaveLength(2);
      expect(stored!.contacts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            full_name: "Ana Souza",
            birthday: "1990-05-10",
            is_primary: true,
          }),
          expect.objectContaining({
            full_name: "Bruno Lima",
            birthday: null,
            is_primary: false,
          }),
        ]),
      );

      const withoutContacts = await repo.createCompany({
        company_name: "Outra Companhia",
        contacts: [],
      });
      const { company: empty } = await repo.getCompany(withoutContacts.id);
      expect(empty!.contacts).toEqual([]);
    });

    it("ignora cartões de contato sem nome, como no SQLite", async () => {
      const created = await repo.createCompany({
        company_name: "Sem Contato S.A.",
        contacts: [{ full_name: "   " }, { full_name: "Contato Válido" }],
      });

      const { company: stored } = await repo.getCompany(created.id);
      expect(stored!.contacts).toHaveLength(1);
      expect(stored!.contacts[0]).toMatchObject({
        full_name: "Contato Válido",
      });
    });

    it("faz rollback completo quando um contato falha", async () => {
      // Objeto circular não é serializável: o driver falha durante a
      // preparação dos parâmetros, dentro da transação, forçando o rollback.
      const circular: any = { full_name: "Contato Inválido" };
      circular.email = circular;

      await expect(
        repo.createCompany({
          company_name: "Rollback S.A.",
          contacts: [circular],
        }),
      ).rejects.toThrow();

      await expect(repo.listCompanies("Rollback")).resolves.toHaveLength(0);
      const { rows } = await client.query<{ n: number }>(
        "SELECT COUNT(*)::int AS n FROM contacts",
      );
      expect(rows[0].n).toBe(0);
    });
  });

  describe("listCompanies", () => {
    it("filtra empresas ativas, inativas e todas com coluna INTEGER", async () => {
      const active = await repo.createCompany({ company_name: "Ativa" });
      const inactive = await repo.createCompany({ company_name: "Inativa" });
      await repo.deactivateCompany(inactive.id);

      await expect(repo.listCompanies(null, true)).resolves.toEqual([
        expect.objectContaining({ id: active.id, is_active: true }),
      ]);
      await expect(repo.listCompanies(null, false)).resolves.toEqual([
        expect.objectContaining({ id: inactive.id, is_active: false }),
      ]);
      expect((await repo.listCompanies(null)).map((company) => company.id)).toEqual(
        expect.arrayContaining([active.id, inactive.id]),
      );
    });

    it("lista com contatos agregados e booleanos convertidos", async () => {
      await repo.createCompany(baseClient);
      await repo.createCompany({
        company_name: "Outra Companhia",
        contacts: [],
      });

      const companies = await repo.listCompanies(null);
      expect(companies).toHaveLength(2);

      const exemplo = companies.find(
        (row) => row.company_name === "Empresa Exemplo Ltda.",
      )!;
      expect(exemplo.is_active).toBe(true);
      expect(exemplo.contacts).toHaveLength(2);
      expect(
        exemplo.contacts.find((contact: any) => contact.is_primary)?.full_name,
      ).toBe("Ana Souza");

      const outra = companies.find(
        (row) => row.company_name === "Outra Companhia",
      )!;
      expect(outra.contacts).toEqual([]);
    });

    it("busca sem distinção de acentos ou caixa", async () => {
      await repo.createCompany({
        company_name: "São Paulo Comércio",
        contacts: [{ full_name: "José Silva" }],
      });
      await repo.createCompany({ company_name: "Acme Indústria" });

      await expect(repo.listCompanies("JOSÉ")).resolves.toHaveLength(1);
      await expect(repo.listCompanies("sao paulo")).resolves.toHaveLength(1);
      await expect(repo.listCompanies("josé")).resolves.toHaveLength(1);
      await expect(repo.listCompanies("acme")).resolves.toHaveLength(1);
      await expect(repo.listCompanies("inexistente")).resolves.toHaveLength(0);
    });
  });

  describe("listCompanyContactOptions", () => {
    it("retorna somente nomes de contatos ativos, inclusive para empresas inativas", async () => {
      const company = await repo.createCompany(baseClient);
      const contacts = (await repo.getCompany(company.id)).company!.contacts as Array<{ id: string; full_name: string }>;
      const inactive = contacts.find((contact) => contact.full_name === "Bruno Lima")!;
      await client.query("UPDATE contacts SET is_active = 0 WHERE id = $1", [inactive.id]);
      await repo.deactivateCompany(company.id);
      expect(await repo.listCompanyContactOptions()).toEqual([{
        id: company.id, company_name: baseClient.company_name, is_active: false,
        contacts: [{ id: contacts.find((contact) => contact.full_name === "Ana Souza")!.id, full_name: "Ana Souza" }],
      }]);
    });
  });

  describe("getCompany", () => {
    it("retorna found=false para cliente inexistente", async () => {
      const result = await repo.getCompany(
        "00000000-0000-4000-8000-000000000000",
      );
      expect(result.found).toBe(false);
      expect(result.company).toBeUndefined();
    });
  });

  describe("updateCompany", () => {
    it("atualiza dados da empresa preservando contatos existentes", async () => {
      const created = await repo.createCompany(baseClient);
      const { company: stored } = await repo.getCompany(created.id);
      const ana = stored!.contacts.find(
        (contact: any) => contact.full_name === "Ana Souza",
      );
      const bruno = stored!.contacts.find(
        (contact: any) => contact.full_name === "Bruno Lima",
      );

      const updated = await repo.updateCompany(created.id, {
        company_name: "Empresa Atualizada Ltda.",
        contacts: [
          { ...ana, full_name: "Ana Souza Editada", is_primary: true },
          { full_name: "Carla Nova", email: "carla@example.com" },
        ],
      });

      expect(updated!.company_name).toBe("Empresa Atualizada Ltda.");

      const { company: after } = await repo.getCompany(created.id);
      expect(after!.contacts).toHaveLength(2);

      const anaAfter = after!.contacts.find(
        (contact: any) => contact.id === ana.id,
      );
      expect(anaAfter).toMatchObject({
        full_name: "Ana Souza Editada",
        email: "ana@example.com",
        is_primary: true,
      });
      expect(
        after!.contacts.find(
          (contact: any) => contact.full_name === "Carla Nova",
        )?.id,
      ).not.toBe(ana.id);
      expect(after!.contacts.map((contact: any) => contact.id)).not.toContain(
        bruno.id,
      );

      // Contato removido do payload é desativado, não apagado.
      const raw = await client.query<{ is_active: number }>(
        "SELECT is_active FROM contacts WHERE id = $1",
        [bruno.id],
      );
      expect(raw.rows[0].is_active).toBe(0);
    });

    it("retorna null para cliente inexistente sem criar contatos", async () => {
      const result = await repo.updateCompany(
        "00000000-0000-4000-8000-000000000000",
        { company_name: "Qualquer", contacts: [{ full_name: "Contato" }] },
      );
      expect(result).toBeNull();
      const { rows } = await client.query<{ n: number }>(
        "SELECT COUNT(*)::int AS n FROM contacts",
      );
      expect(rows[0].n).toBe(0);
    });
  });

  describe("deactivateCompany", () => {
    it("preserva empresa sem relacionamentos ao desativá-la", async () => {
      const created = await repo.createCompany({ company_name: "Sem relações" });

      expect((await repo.deactivateCompany(created.id)).found).toBe(true);
      expect((await repo.getCompany(created.id)).company).toMatchObject({
        id: created.id,
        is_active: false,
      });
      expect(await repo.listCompanyOptions()).toEqual([]);
      expect(await repo.listCompanyOptions(true)).toEqual([
        { id: created.id, company_name: "Sem relações", trade_name: null, is_active: false },
      ]);
    });

    it("desativa preservando o registro e sinaliza inexistentes", async () => {
      const created = await repo.createCompany(baseClient);

      const result = await repo.deactivateCompany(created.id);
      expect(result.found).toBe(true);

      const { company: stored } = await repo.getCompany(created.id);
      expect(stored!.is_active).toBe(false);

      const missing = await repo.deactivateCompany(
        "00000000-0000-4000-8000-000000000000",
      );
      expect(missing.found).toBe(false);
    });
  });

  describe("listCompanyOptions", () => {
    it("lista apenas ativos por padrão e inclui inativos quando solicitado", async () => {
      const active = await repo.createCompany({ company_name: "Ativa Ltda." });
      const inactive = await repo.createCompany({
        company_name: "Inativa Ltda.",
      });
      await repo.deactivateCompany(inactive.id);

      const onlyActive = await repo.listCompanyOptions();
      expect(onlyActive).toEqual([
        {
          id: active.id,
          company_name: "Ativa Ltda.",
          trade_name: null,
          is_active: true,
        },
      ]);

      const all = await repo.listCompanyOptions(true);
      expect(all).toEqual([
        {
          id: active.id,
          company_name: "Ativa Ltda.",
          trade_name: null,
          is_active: true,
        },
        {
          id: inactive.id,
          company_name: "Inativa Ltda.",
          trade_name: null,
          is_active: false,
        },
      ]);
    });
  });
});
