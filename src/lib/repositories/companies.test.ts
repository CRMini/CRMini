import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import {
  createCompany,
  deactivateCompany,
  getCompany,
  listCompanyOptions,
  listCompanyContactOptions,
  listCompanySummaries,
  listCompanies,
  updateCompany,
} from "./companies";
import { deactivateContact } from "./contacts";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM events; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
  );
}

beforeEach(cleanTables);

const baseClient = {
  company_name: "Empresa Exemplo Ltda.",
  trade_name: "Exemplo",
  industry: "Tecnologia da Informação",
  contacts: [
    {
      full_name: "Maria Silva",
      email: "maria@example.com",
      birthday: "1990-05-10",
      is_primary: true,
    },
    { full_name: "João Souza", job_title: "Gerente" },
  ],
};

describe("listCompanyContactOptions", () => {
  it("retorna apenas IDs e nomes dos contatos ativos sem dados privados", async () => {
    const company = await createCompany(baseClient);
    const original = (await getCompany(company.id)).company!;
    const removed = original.contacts.find((contact: { full_name: string }) => contact.full_name === "João Souza");
    await deactivateContact(removed.id);
    expect(await listCompanyContactOptions()).toEqual([{
      id: company.id,
      company_name: "Empresa Exemplo Ltda.",
      is_active: true,
      contacts: [{
        id: original.contacts.find((contact: { full_name: string }) => contact.full_name === "Maria Silva").id,
        full_name: "Maria Silva",
      }],
    }]);
  });

  it("inclui empresa inativa sem contatos, para preservar o vínculo na edição", async () => {
    const company = await createCompany({ company_name: "Sem contatos", notes: "Privado" });
    await deactivateCompany(company.id);
    expect(await listCompanyContactOptions()).toEqual([{
      id: company.id,
      company_name: "Sem contatos",
      is_active: false,
      contacts: [],
    }]);
  });
});

describe("listCompanySummaries", () => {
  it("pagina empresas em SQL antes da projeção de contatos e mantém ordenação estável", async () => {
    const db = getDb();
    const insert = db.prepare("INSERT INTO companies (id, company_name, created_at) VALUES (?, ?, ?)");
    const insertContact = db.prepare("INSERT INTO contacts (id, company_id, full_name) VALUES (?, ?, ?)");
    for (let index = 1; index <= 27; index++) {
      const id = `company-${String(index).padStart(2, "0")}`;
      insert.run(id, `Empresa ${index}`, "2026-01-01T00:00:00.000Z");
      insertContact.run(`contact-${index}`, id, "Pessoa Busca");
      insertContact.run(`secondary-${index}`, id, "Outra Pessoa");
    }
    const first = await listCompanySummaries("busca", true, { limit: 26, offset: 0 });
    const second = await listCompanySummaries("busca", true, { limit: 26, offset: 25 });
    expect(first).toHaveLength(26);
    expect(first[0].id).toBe("company-27");
    expect(first[25].id).toBe("company-02");
    expect(second.map((row) => row.id)).toEqual(["company-02", "company-01"]);
    expect(new Set(first.map((row) => row.id)).size).toBe(26);
    expect(first[0].contact_name).toBe("Pessoa Busca");
    expect(await listCompanySummaries("inexistente", true, { limit: 26, offset: 0 })).toEqual([]);
    await deactivateCompany("company-27");
    expect((await listCompanySummaries("busca", true, { limit: 2, offset: 0 })).map((row) => row.id))
      .toEqual(["company-26", "company-25"]);
    expect((await listCompanySummaries("busca", false, { limit: 2, offset: 0 })).map((row) => row.id))
      .toEqual(["company-27"]);
  });
  it("projeta somente o contato principal ativo e os campos exibidos", async () => {
    const company = await createCompany(baseClient);
    const rows = await listCompanySummaries(null, true);
    expect(rows).toEqual([expect.objectContaining({
      id: company.id,
      is_active: true,
      contact_name: "Maria Silva",
      contact_email: "maria@example.com",
    })]);
    expect(rows[0]).not.toHaveProperty("contacts");
    expect(rows[0]).not.toHaveProperty("tax_id");
    expect(rows[0]).not.toHaveProperty("notes");
    const contactId = (await getCompany(company.id)).company!.contacts
      .find((contact: { is_primary: boolean }) => contact.is_primary).id;
    await deactivateContact(contactId);
    expect((await listCompanySummaries(null))[0].contact_name).toBe("João Souza");
  });

  it("busca por qualquer contato ativo sem projetar o contato que não é principal", async () => {
    const company = await createCompany(baseClient);
    expect((await listCompanySummaries("joao"))[0]).toMatchObject({
      id: company.id, contact_name: "Maria Silva",
    });
    const secondId = (await getCompany(company.id)).company!.contacts
      .find((contact: { full_name: string }) => contact.full_name === "João Souza").id;
    await deactivateContact(secondId);
    expect(await listCompanySummaries("joao")).toEqual([]);
    expect(await listCompanySummaries("exemplo")).toHaveLength(1);
    await deactivateCompany(company.id);
    expect(await listCompanySummaries(null, true)).toEqual([]);
    expect((await listCompanySummaries(null, false))[0].is_active).toBe(false);
  });

  it("inclui empresas sem contatos e usa e-mail da empresa como fallback na interface", async () => {
    await createCompany({ company_name: "Sem contatos", email: "geral@example.test" });
    expect(await listCompanySummaries(null)).toEqual([expect.objectContaining({
      contact_name: null, contact_email: null, email: "geral@example.test",
    })]);
  });
});

describe("createCompany", () => {
  it("persiste descrição e bairro sem misturar observações antigas", async () => {
    const company = await createCompany({
      company_name: "Empresa Modelo",
      neighborhood: "Centro",
      description: "Atuação regional",
      notes: "Nota interna",
      contacts: [],
    });
    expect((await getCompany(company.id)).company).toMatchObject({
      neighborhood: "Centro",
      description: "Atuação regional",
      notes: "Nota interna",
    });
    await updateCompany(company.id, { company_name: "Empresa Modelo", contacts: [] });
    expect((await getCompany(company.id)).company).toMatchObject({
      neighborhood: "Centro",
      description: "Atuação regional",
    });
    await updateCompany(company.id, {
      company_name: "Empresa Modelo",
      neighborhood: "",
      description: "",
      contacts: [],
    });
    expect((await getCompany(company.id)).company).toMatchObject({
      neighborhood: "",
      description: "",
    });
  });
  it("cria cliente e contatos em uma única transação", async () => {
    const client = await createCompany(baseClient);

    expect(client.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(client.is_active).toBe(true);
    expect(client.country).toBe("Brasil");

    const { company: stored, found } = await getCompany(client.id);
    expect(found).toBe(true);
    expect(stored!.company_name).toBe("Empresa Exemplo Ltda.");
    expect(stored!.contacts).toHaveLength(2);
    expect(stored!.contacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          full_name: "Maria Silva",
          birthday: "1990-05-10",
          is_primary: true,
        }),
        expect.objectContaining({
          full_name: "João Souza",
          birthday: null,
          is_primary: false,
        }),
      ]),
    );
  });

  it("ignora contatos sem nome e faz rollback completo em caso de falha", async () => {
    await expect(
      createCompany({
        company_name: "Rollback S.A.",
        contacts: [
          { full_name: "   " },
          { full_name: "Válido" },
          { full_name: "Inválido", email: { formato: "não suportado" } },
        ],
      }),
    ).rejects.toThrow();

    expect(await listCompanies("Rollback")).toHaveLength(0);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM contacts").get()).toEqual(
      { n: 0 },
    );
  });
});

describe("listCompanies", () => {
  it("filtra ativos sem esconder os inativos do modo todas", async () => {
    const active = await createCompany({ company_name: "Ativa", contacts: [] });
    const inactive = await createCompany({ company_name: "Inativa", contacts: [{ full_name: "Contato Exemplo" }] });
    await deactivateCompany(inactive.id);
    expect((await listCompanies(null, true)).map((row) => row.id)).toEqual([active.id]);
    expect((await listCompanies(null, false)).map((row) => row.id)).toEqual([inactive.id]);
    expect(await listCompanies(null)).toHaveLength(2);
  });

  it("considera apenas interações ocorridas e ativas para o último contato", async () => {
    const company = await createCompany({ company_name: "Histórico", contacts: [] });
    const db = getDb();
    const insert = db.prepare(
      `INSERT INTO events (id, company_id, event_type, title, occurred_at, is_active)
       VALUES (?, ?, ?, 'Contato', ?, ?)`,
    );
    insert.run("note", company.id, "nota", "2026-12-05", 1);
    insert.run("call", company.id, "ligacao", "2026-12-03", 1);
    insert.run("hidden", company.id, "reuniao", "2026-12-07", 0);
    expect((await listCompanies(null, true))[0].last_contact_at).toBe("2026-12-03");
    insert.run("message", company.id, "mensagem", "2026-12-06", 1);
    expect((await listCompanies(null, true))[0].last_contact_at).toBe("2026-12-06");
  });
  it("lista todos com contatos agregados e booleanos", async () => {
    await createCompany(baseClient);
    await createCompany({ company_name: "Outra Companhia", contacts: [] });

    const companies = await listCompanies(null);

    expect(companies).toHaveLength(2);
    const exemplo = companies.find(
      (client) => client.company_name === "Empresa Exemplo Ltda.",
    )!;
    expect(exemplo.is_active).toBe(true);
    expect(exemplo.contacts).toHaveLength(2);
    expect(
      exemplo.contacts.find((contact: any) => contact.is_primary)?.full_name,
    ).toBe("Maria Silva");
    const outra = companies.find(
      (client) => client.company_name === "Outra Companhia",
    )!;
    expect(outra.contacts).toEqual([]);
  });

  it.each([
    ["nome da empresa", "empresa exemplo", 1],
    ["nome do contato", "maria", 1],
    ["termo sem correspondência", "inexistente", 0],
  ])("filtra por %s", async (_label, search, expected) => {
    await createCompany(baseClient);
    expect(await listCompanies(search)).toHaveLength(expected);
  });

  it("busca nomes sem distinção de acentos ou caixa", async () => {
    await createCompany({
      company_name: "São Paulo Comércio",
      contacts: [{ full_name: "José Silva" }],
    });
    expect(await listCompanies("JOSÉ")).toHaveLength(1);
    expect(await listCompanies("sao paulo")).toHaveLength(1);
  });
});

describe("getCompany", () => {
  it("retorna found=false para cliente inexistente", async () => {
    const result = await getCompany("00000000-0000-4000-8000-000000000000");
    expect(result.found).toBe(false);
    expect(result.company).toBeUndefined();
  });
});

describe("updateCompany", () => {
  it("atualiza contatos com id existente preservando o id", async () => {
    const client = await createCompany(baseClient);
    const { company: stored } = await getCompany(client.id);
    const maria = stored!.contacts.find(
      (contact: any) => contact.full_name === "Maria Silva",
    );
    const joao = stored!.contacts.find(
      (contact: any) => contact.full_name === "João Souza",
    );

    await updateCompany(client.id, {
      company_name: "Empresa Exemplo Ltda.",
      contacts: [
        { ...maria, full_name: "Maria Silva Atualizada", is_primary: true },
        { ...joao },
        { full_name: "Contato Novo", email: "novo@example.com" },
      ],
    });

    const { company: after } = await getCompany(client.id);
    expect(after!.contacts).toHaveLength(3);
    const byId = Object.fromEntries(
      after!.contacts.map((contact: any) => [contact.id, contact]),
    );
    expect(byId[maria.id]).toMatchObject({
      full_name: "Maria Silva Atualizada",
      email: "maria@example.com",
      is_primary: true,
    });
    expect(byId[joao.id]).toMatchObject({ full_name: "João Souza" });
    expect(
      after!.contacts.find(
        (contact: any) => contact.full_name === "Contato Novo",
      )?.id,
    ).not.toBe(maria.id);
  });

  it("desativa contatos ausentes do payload sem apagar a linha", async () => {
    const client = await createCompany(baseClient);
    const { company: stored } = await getCompany(client.id);
    const maria = stored!.contacts.find(
      (contact: any) => contact.full_name === "Maria Silva",
    );

    await updateCompany(client.id, {
      company_name: "Empresa Exemplo Ltda.",
      contacts: [{ ...maria }],
    });

    const { company: after } = await getCompany(client.id);
    expect(after!.contacts).toHaveLength(1);
    expect(after!.contacts[0].id).toBe(maria.id);

    const removed = getDb()
      .prepare("SELECT full_name, is_active FROM contacts WHERE id = ?")
      .get(
        stored!.contacts.find(
          (contact: any) => contact.full_name === "João Souza",
        ).id,
      ) as { full_name: string; is_active: number };
    expect(removed).toEqual({ full_name: "João Souza", is_active: 0 });
  });

  it("aceita contato desativado após abrir formulário sem reativá-lo", async () => {
    const client = await createCompany(baseClient);
    const { company: stored } = await getCompany(client.id);
    const maria = stored!.contacts.find((contact: any) => contact.full_name === "Maria Silva");
    await deactivateContact(maria.id);

    const updated = await updateCompany(client.id, {
      company_name: "Empresa Atualizada",
      contacts: [{ ...maria, full_name: "Maria Silva Editada" }],
    });

    expect(updated!.company_name).toBe("Empresa Atualizada");
    expect(getDb().prepare("SELECT is_active FROM contacts WHERE id = ?").get(maria.id)).toEqual({ is_active: 0 });
  });

  it.each([
    [
      "tarefa",
      (companyId: string, contactId: string) => {
        const db = getDb();
        db.prepare(
          `INSERT INTO tasks (id, contact_type, subject, scheduled_at)
           VALUES ('task-1', 'email', 'Retorno', '2026-10-25T12:00:00.000Z')`,
        ).run();
        db.prepare(
          `INSERT INTO task_entity_links (task_id, entity_type, entity_id)
           VALUES ('task-1', 'company', ?)`,
        ).run(companyId);
        db.prepare(
          `INSERT INTO task_contact_associations (task_id, contact_id)
           VALUES ('task-1', ?)`,
        ).run(contactId);
      },
      "SELECT contact_id FROM task_contact_associations WHERE task_id = 'task-1'",
    ],
    [
      "oportunidade",
      (companyId: string, contactId: string) =>
        getDb()
          .prepare(
            `INSERT INTO opportunities (id, name, company_id, contact_id)
             VALUES ('opp-1', 'Projeto', ?, ?)`,
          )
          .run(companyId, contactId),
      "SELECT contact_id FROM opportunities WHERE id = 'opp-1'",
    ],
  ])(
    "desativa contato com %s vinculada preservando linha e vínculo",
    async (_label, insertDependency, dependencyQuery) => {
      const client = await createCompany(baseClient);
      const { company: stored } = await getCompany(client.id);
      const maria = stored!.contacts.find(
        (contact: any) => contact.full_name === "Maria Silva",
      );
      insertDependency(client.id, maria.id);

      const updated = await updateCompany(client.id, {
        company_name: "Nome Aplicado",
        contacts: [{ full_name: "Contato Substituto" }],
      });

      expect(updated!.company_name).toBe("Nome Aplicado");

      const { company: after } = await getCompany(client.id);
      expect(after!.company_name).toBe("Nome Aplicado");
      expect(after!.contacts).toHaveLength(1);
      expect(after!.contacts[0].full_name).toBe("Contato Substituto");

      const storedContact = getDb()
        .prepare("SELECT full_name, is_active FROM contacts WHERE id = ?")
        .get(maria.id) as { full_name: string; is_active: number };
      expect(storedContact).toEqual({
        full_name: "Maria Silva",
        is_active: 0,
      });

      const dependency = getDb().prepare(dependencyQuery).get() as {
        contact_id: string;
      };
      expect(dependency.contact_id).toBe(maria.id);

      const activeRows = getDb()
        .prepare(
          "SELECT COUNT(*) AS n FROM contacts WHERE company_id = ? AND is_active = 1",
        )
        .get(client.id) as { n: number };
      expect(activeRows.n).toBe(1);
    },
  );

  it("ignora contatos desativados na busca e na listagem do cliente", async () => {
    const client = await createCompany(baseClient);
    const { company: stored } = await getCompany(client.id);
    const maria = stored!.contacts.find(
      (contact: any) => contact.full_name === "Maria Silva",
    );

    await deactivateContact(maria.id);

    const { company: after } = await getCompany(client.id);
    expect(after!.contacts).toHaveLength(1);
    expect(after!.contacts[0].full_name).toBe("João Souza");
    expect(after!.contacts.map((contact: any) => contact.id)).not.toContain(
      maria.id,
    );

    const all = await listCompanies(null);
    expect(all[0].contacts).toHaveLength(1);
    expect(all[0].contacts[0].full_name).toBe("João Souza");

    expect(await listCompanies("maria")).toHaveLength(0);
    expect(await listCompanies("Empresa Exemplo")).toHaveLength(1);
  });

  it("atualiza dados da empresa e substitui os contatos", async () => {
    const client = await createCompany(baseClient);

    const updated = await updateCompany(client.id, {
      company_name: "Empresa Renomeada",
      country: "",
      contacts: [{ full_name: "Novo Contato", is_primary: true }],
    });

    expect(updated!.company_name).toBe("Empresa Renomeada");
    expect(updated!.country).toBe("Brasil");

    const { company: stored } = await getCompany(client.id);
    expect(stored!.contacts).toHaveLength(1);
    expect(stored!.contacts[0]).toMatchObject({
      full_name: "Novo Contato",
      is_primary: true,
    });
  });

  it("retorna null para cliente inexistente sem criar contatos", async () => {
    const result = await updateCompany("00000000-0000-4000-8000-000000000000", {
      company_name: "Qualquer",
      contacts: [{ full_name: "Contato" }],
    });
    expect(result).toBeNull();
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM contacts").get()).toEqual(
      { n: 0 },
    );
  });

  it("faz rollback mantendo dados anteriores quando um contato falha", async () => {
    const client = await createCompany(baseClient);

    await expect(
      updateCompany(client.id, {
        company_name: "Nome Alterado",
        contacts: [{ full_name: "Inválido", email: { formato: "ruim" } }],
      }),
    ).rejects.toThrow();

    const { company: stored } = await getCompany(client.id);
    expect(stored!.company_name).toBe("Empresa Exemplo Ltda.");
    expect(stored!.contacts).toHaveLength(2);
  });
});

describe("listCompanyOptions", () => {
  it("lista apenas ativos por padrão e inclui inativos quando solicitado", async () => {
    const active = await createCompany({ company_name: "Ativa Ltda." });
    const inactive = await createCompany({ company_name: "Inativa Ltda.", contacts: [{ full_name: "Contato Exemplo" }] });
    await deactivateCompany(inactive.id);

    const onlyActive = await listCompanyOptions();
    expect(onlyActive).toEqual([
      { id: active.id, company_name: "Ativa Ltda.", trade_name: null, is_active: true },
    ]);

    const all = await listCompanyOptions(true);
    expect(all).toEqual([
      { id: active.id, company_name: "Ativa Ltda.", trade_name: null, is_active: true },
      { id: inactive.id, company_name: "Inativa Ltda.", trade_name: null, is_active: false },
    ]);
  });
});

describe("deactivateCompany", () => {
  it("desativa empresas sem relações preservando-as nas opções e sinaliza inexistentes", async () => {
    const client = await createCompany({ company_name: "Empresa sem relações", contacts: [] });

    const result = await deactivateCompany(client.id);
    expect(result.found).toBe(true);

    const { company: stored } = await getCompany(client.id);
    expect(stored).toMatchObject({ id: client.id, is_active: false });
    expect(await listCompanyOptions()).toEqual([]);
    expect(await listCompanyOptions(true)).toEqual([
      { id: client.id, company_name: "Empresa sem relações", trade_name: null, is_active: false },
    ]);

    const missing = await deactivateCompany(
      "00000000-0000-4000-8000-000000000000",
    );
    expect(missing.found).toBe(false);
  });
  it("desativa sem remover contatos existentes", async () => {
    const client = await createCompany({
      ...baseClient,
      contacts: [{ full_name: "Contato Fictício" }],
    });
    await deactivateCompany(client.id);
    const { company } = await getCompany(client.id);
    expect(company?.is_active).toBe(false);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM contacts WHERE company_id = ?").get(client.id)).toEqual({ n: 1 });
  });
  it("preserva uma empresa com histórico mesmo sem contatos", async () => {
    const company = await createCompany({ company_name: "Empresa com histórico", contacts: [] });
    getDb().prepare(
      "INSERT INTO events (id, company_id, event_type, title, occurred_at) VALUES (?, ?, 'nota', 'Registro', '2026-12-01')",
    ).run("event-company", company.id);
    expect((await deactivateCompany(company.id)).found).toBe(true);
    expect((await getCompany(company.id)).company?.is_active).toBe(false);
    expect(getDb().prepare("SELECT company_id FROM events WHERE id = ?").get("event-company")).toEqual({
      company_id: company.id,
    });
  });
  it("preserva a empresa vinculada a uma tarefa sem contatos", async () => {
    const company = await createCompany({ company_name: "Empresa com tarefa", contacts: [] });
    getDb().prepare(
      "INSERT INTO tasks (id, contact_type, subject, scheduled_at) VALUES (?, 'Tarefa', 'Acompanhar', '2026-12-14T12:00:00.000Z')",
    ).run("task-company");
    getDb().prepare(
      "INSERT INTO task_entity_links (task_id, entity_type, entity_id) VALUES (?, 'company', ?)",
    ).run("task-company", company.id);
    await deactivateCompany(company.id);
    expect((await getCompany(company.id)).company?.is_active).toBe(false);
    expect(getDb().prepare("SELECT entity_id FROM task_entity_links WHERE task_id = ?").get("task-company")).toEqual({
      entity_id: company.id,
    });
  });
});

describe("integridade referencial", () => {
  it("remove contatos em cascata quando o cliente é excluído no banco", async () => {
    const client = await createCompany(baseClient);

    getDb().prepare("DELETE FROM companies WHERE id = ?").run(client.id);

    expect(getDb().prepare("SELECT COUNT(*) AS n FROM contacts").get()).toEqual(
      { n: 0 },
    );
  });
});
