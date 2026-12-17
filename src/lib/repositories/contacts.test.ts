import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import { createCompany, deactivateCompany } from "./companies";
import {
  createContact,
  deactivateContact,
  getContact,
  listContactPage,
  listContacts,
  reactivateContact,
  updateContact,
} from "./contacts";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM lead_contacts; DELETE FROM leads; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
  );
}

beforeEach(async () => {
  cleanTables();
  await createCompany({
    company_name: "Aurora Tecnologia Ltda.",
    trade_name: "Aurora",
    industry: "Tecnologia da Informação",
    contacts: [
      {
        full_name: "Mariana Costa",
        email: "mariana@example.com",
        job_title: "Diretora",
        is_primary: true,
      },
      { full_name: "Rafael Mendes", job_title: "Gerente" },
    ],
  });
  await createCompany({
    company_name: "Verde Vivo S.A.",
    industry: "Varejo e produtos naturais",
    contacts: [{ full_name: "Camila Oliveira", is_primary: true }],
  });
});

describe("listContacts", () => {
  it("ordena e pagina globalmente empresas e leads, com desempate estável e projeção compacta", async () => {
    getDb().exec(`
      INSERT OR IGNORE INTO industries (id, name) VALUES ('industry-global', 'Tecnologia da Informação');
      INSERT OR IGNORE INTO segments (id, name) VALUES ('segment-global', 'Empresarial');
    `);
    getDb().prepare(
      `INSERT INTO leads (id, company_name, trade_name, tax_id, industry_id, segment_id,
        revenue_band, employee_band, street, street_number, neighborhood, city_id,
        state, postal_code, country_id, lead_source_id)
      VALUES ('lead-global', 'Aurora Tecnologia Ltda.', 'Aurora Lead', '00000000000000',
        'industry-global', 'segment-global', 'Até R$ 10 milhões', '1-50',
        'Rua Fictícia', '1', 'Centro', 'city-sao-paulo', 'SP', '00000-000',
        'country-brasil', 'lead-source-site')`,
    ).run();
    await createContact({ lead_id: "lead-global", full_name: "Ana", is_primary: true, phone: "11 91234-0000" });
    await createContact({ lead_id: "lead-global", full_name: "Rafael Mendes", email: "rafael@exemplo.test" });
    const companyId = (getDb().prepare("SELECT id FROM companies WHERE company_name = 'Aurora Tecnologia Ltda.'").get() as { id: string }).id;
    await createContact({ company_id: companyId, full_name: "Rafael Mendes" });
    const all = await listContactPage(null, null, false, { limit: 20, offset: 0 });
    expect(all.map((row) => row.full_name)).toEqual([
      "Ana", "Mariana Costa", "Rafael Mendes", "Rafael Mendes", "Rafael Mendes", "Camila Oliveira",
    ]);
    expect(all.slice(2, 5).map((row) => row.id)).toEqual(
      all.slice(2, 5).map((row) => row.id).sort(),
    );
    expect(all[0]).toMatchObject({ lead_id: "lead-global", company_id: null, is_primary: true, is_active: true });
    expect(all.find((row) => row.full_name === "Mariana Costa")).toMatchObject({ lead_id: null, company_id: companyId, is_primary: true });
    expect(all[0]).not.toHaveProperty("notes");
    expect(all[0]).not.toHaveProperty("birthday");
    const pages = await Promise.all([0, 2, 4].map((offset) => listContactPage(null, null, false, { limit: 2, offset })));
    expect(pages.flat().map((row) => row.id)).toEqual(all.map((row) => row.id));
    expect(await listContactPage(null, null, false, { limit: 2, offset: 6 })).toEqual([]);
    expect((await listContacts(null, null)).map((row) => row.id)).toHaveLength(all.length);

    const leadContact = all.find((row) => row.lead_id === "lead-global" && row.full_name === "Rafael Mendes")!;
    getDb().prepare("UPDATE lead_contacts SET is_active = 0 WHERE id = ?").run(leadContact.id);
    expect(await listContactPage("rafael", "Tecnologia da Informação", false, { limit: 10, offset: 0 }))
      .toHaveLength(2);
    expect(await listContactPage("rafael", "Tecnologia da Informação", true, { limit: 10, offset: 0 }))
      .toHaveLength(3);
    expect((await listContactPage("91234", "Tecnologia da Informação", false, { limit: 10, offset: 0 }))
      .map((row) => row.full_name)).toEqual(["Ana"]);
    expect(await listContactPage("rafael", "Segmento ausente", true, { limit: 10, offset: 0 }))
      .toEqual([]);
  });
  it("cria contato com cliente vinculado e campos opcionais nulos", async () => {
    const company = getDb().prepare("SELECT id FROM companies LIMIT 1").get() as { id: string };
    const contact = await createContact({ company_id: company.id, full_name: "  Novo Nome  " });
    expect(contact).toMatchObject({ company_id: company.id, full_name: "Novo Nome", birthday: null });
  });

  it("não cria contato sem cliente existente", async () => {
    await expect(createContact({ company_id: "missing", full_name: "Nome" })).resolves.toBeUndefined();
  });

  it("lista contatos com dados da empresa e is_primary booleano", async () => {
    const contacts = await listContacts(null, null);

    expect(contacts).toHaveLength(3);
    const mariana = contacts.find(
      (contact) => contact.full_name === "Mariana Costa",
    )!;
    expect(mariana).toMatchObject({
      company_name: "Aurora Tecnologia Ltda.",
      trade_name: "Aurora",
      industry: "Tecnologia da Informação",
      is_primary: true,
    });
    expect(typeof mariana.is_primary).toBe("boolean");
    expect(mariana.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const rafael = contacts.find(
      (contact) => contact.full_name === "Rafael Mendes",
    )!;
    expect(rafael.is_primary).toBe(false);
  });

  it("ordena por empresa com contato principal primeiro", async () => {
    const contacts = await listContacts(null, null);

    expect(contacts.map((contact) => contact.full_name)).toEqual([
      "Mariana Costa",
      "Rafael Mendes",
      "Camila Oliveira",
    ]);
  });

  it.each([
    ["nome do contato", "rafael", ["Rafael Mendes"]],
    ["e-mail", "mariana@example.com", ["Mariana Costa"]],
    ["cargo", "diretora", ["Mariana Costa"]],
    ["nome fantasia da empresa", "aurora", ["Mariana Costa", "Rafael Mendes"]],
    ["termo sem correspondência", "xyz", []],
  ])("filtra por %s", async (_label, query, expected) => {
    const contacts = await listContacts(query, null);
    expect(contacts.map((contact) => contact.full_name)).toEqual(expected);
  });

  it("busca ignorando acentos e caixa em nomes e empresas", async () => {
    await createCompany({
      company_name: "São Paulo Serviços",
      contacts: [{ full_name: "José Silva" }],
    });
    expect(
      (await listContacts("JOSÉ", null)).map((c) => c.full_name),
    ).toContain("José Silva");
    expect(
      (await listContacts("sao paulo", null)).map((c) => c.full_name),
    ).toContain("José Silva");
  });

  it("busca contatos pelos dígitos do telefone formatado", async () => {
    const company = getDb()
      .prepare("SELECT id FROM companies WHERE company_name = ?")
      .get("Aurora Tecnologia Ltda.") as { id: string };
    await createContact({
      company_id: company.id,
      full_name: "Contato Telefone",
      phone: "(11) 91234-5678",
    });

    for (const query of ["1191234", "91234", "912345678"]) {
      const contacts = await listContacts(query, null);
      expect(contacts.map((contact) => contact.full_name)).toEqual([
        "Contato Telefone",
      ]);
    }

    expect(await listContacts("xyz", null)).toEqual([]);
  });

  it("filtra por segmento da empresa", async () => {
    const contacts = await listContacts(null, "Varejo e produtos naturais");
    expect(contacts.map((contact) => contact.full_name)).toEqual([
      "Camila Oliveira",
    ]);
  });
});

describe("createContact", () => {
  function companyId(companyName: string) {
    return (
      getDb()
        .prepare("SELECT id FROM companies WHERE company_name = ?")
        .get(companyName) as { id: string }
    ).id;
  }

  function contactCount() {
    return (
      getDb().prepare("SELECT COUNT(*) AS total FROM contacts").get() as {
        total: number;
      }
    ).total;
  }

  it("persiste todos os campos opcionais e o contato principal", async () => {
    const companyIdValue = companyId("Verde Vivo S.A.");
    const contact = await createContact({
      company_id: companyIdValue,
      full_name: "  Beatriz Lima  ",
      job_title: "CTO",
      email: "beatriz@example.com",
      phone: "+55 11 3000-1000",
      mobile: "+55 11 90000-1000",
      birthday: "1990-02-03",
      linkedin_url: "https://www.linkedin.com/in/beatriz-exemplo",
      notes: "Prefere contato por e-mail",
      is_primary: true,
    });

    expect(contact).toMatchObject({
      company_id: companyIdValue,
      full_name: "Beatriz Lima",
      job_title: "CTO",
      email: "beatriz@example.com",
      phone: "+55 11 3000-1000",
      mobile: "+55 11 90000-1000",
      birthday: "1990-02-03",
      linkedin_url: "https://www.linkedin.com/in/beatriz-exemplo",
      notes: "Prefere contato por e-mail",
      is_primary: 1,
    });

    const listed = (await listContacts("Beatriz", null))[0];
    expect(listed).toMatchObject({
      full_name: "Beatriz Lima",
      company_name: "Verde Vivo S.A.",
      is_primary: true,
    });
  });

  it("grava campos opcionais vazios como nulos e mantém is_primary falso", async () => {
    const companyIdValue = companyId("Aurora Tecnologia Ltda.");
    const contact = await createContact({
      company_id: companyIdValue,
      full_name: "Sem Extras",
      job_title: "",
      email: "",
      phone: "",
      mobile: "",
      birthday: "",
      linkedin_url: "",
      notes: "",
      is_primary: false,
    });

    expect(contact).toMatchObject({
      job_title: null,
      email: null,
      phone: null,
      mobile: null,
      birthday: null,
      linkedin_url: null,
      notes: null,
      is_primary: 0,
    });
  });

  it("não cria contato para cliente inativo", async () => {
    const companyIdValue = companyId("Verde Vivo S.A.");
    await deactivateCompany(companyIdValue);
    const totalBefore = contactCount();

    await expect(
      createContact({ company_id: companyIdValue, full_name: "Cliente Inativo" }),
    ).resolves.toBeUndefined();
    expect(contactCount()).toBe(totalBefore);
  });

  it("não insere linha quando o cliente não existe", async () => {
    const totalBefore = contactCount();

    await expect(
      createContact({ company_id: "missing", full_name: "Fantasma" }),
    ).resolves.toBeUndefined();
    expect(contactCount()).toBe(totalBefore);
  });
});

describe("getContact", () => {
  function contactId(fullName: string) {
    return (
      getDb()
        .prepare("SELECT id FROM contacts WHERE full_name = ?")
        .get(fullName) as { id: string }
    ).id;
  }

  it("retorna o contato com dados da empresa e is_primary booleano", async () => {
    const id = contactId("Mariana Costa");

    const contact = await getContact(id);

    expect(contact).toMatchObject({
      id,
      full_name: "Mariana Costa",
      job_title: "Diretora",
      email: "mariana@example.com",
      company_name: "Aurora Tecnologia Ltda.",
      trade_name: "Aurora",
      industry: "Tecnologia da Informação",
      is_primary: true,
    });
    expect(typeof contact!.is_primary).toBe("boolean");
  });

  it("retorna is_primary falso para contato não principal", async () => {
    const id = contactId("Rafael Mendes");

    const contact = await getContact(id);

    expect(contact).toMatchObject({ full_name: "Rafael Mendes", is_primary: false });
    expect(typeof contact!.is_primary).toBe("boolean");
  });

  it("retorna undefined para contato inexistente", async () => {
    await expect(getContact("missing-contact")).resolves.toBeUndefined();
  });
});

describe("updateContact", () => {
  function contactId(fullName: string) {
    return (
      getDb()
        .prepare("SELECT id FROM contacts WHERE full_name = ?")
        .get(fullName) as { id: string }
    ).id;
  }

  function companyId(companyName: string) {
    return (
      getDb()
        .prepare("SELECT id FROM companies WHERE company_name = ?")
        .get(companyName) as { id: string }
    ).id;
  }

  it("atualiza todos os campos, normaliza o nome e preserva o cliente original", async () => {
    const id = contactId("Rafael Mendes");
    const originalClientId = companyId("Aurora Tecnologia Ltda.");
    const otherClientId = companyId("Verde Vivo S.A.");
    getDb()
      .prepare(
        "UPDATE contacts SET created_at = ?, updated_at = ? WHERE id = ?",
      )
      .run("2020-01-01T00:00:00.000Z", "2020-01-01T00:00:00.000Z", id);

    const updated = await updateContact(id, {
      company_id: otherClientId,
      full_name: "  Rafael Mendes Silva  ",
      job_title: "Head de Engenharia",
      email: "rafael.silva@example.com",
      phone: "(11) 3333-1000",
      mobile: "(11) 91234-5678",
      birthday: "1985-07-09",
      linkedin_url: "https://www.linkedin.com/in/rafael-exemplo",
      notes: "Prefere contato por telefone",
      is_primary: true,
    });

    expect(updated).toMatchObject({
      id,
      company_id: originalClientId,
      full_name: "Rafael Mendes Silva",
      job_title: "Head de Engenharia",
      email: "rafael.silva@example.com",
      phone: "(11) 3333-1000",
      mobile: "(11) 91234-5678",
      birthday: "1985-07-09",
      linkedin_url: "https://www.linkedin.com/in/rafael-exemplo",
      notes: "Prefere contato por telefone",
      is_primary: true,
    });
    expect(updated!.is_primary).toBe(true);
    expect(updated!.created_at).toBe("2020-01-01T00:00:00.000Z");
    expect(updated!.updated_at).not.toBe("2020-01-01T00:00:00.000Z");
    expect(updated!.updated_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );

    const reloaded = await getContact(id);
    expect(reloaded).toMatchObject({
      company_id: originalClientId,
      company_name: "Aurora Tecnologia Ltda.",
      full_name: "Rafael Mendes Silva",
      is_primary: true,
    });
  });

  it("grava campos opcionais vazios como nulos e desmarca o contato principal", async () => {
    const id = contactId("Mariana Costa");

    const updated = await updateContact(id, {
      full_name: "  Mariana Costa  ",
      job_title: "",
      email: "",
      phone: "",
      mobile: "",
      birthday: "",
      linkedin_url: "",
      notes: "",
      is_primary: false,
    });

    expect(updated).toMatchObject({
      full_name: "Mariana Costa",
      job_title: null,
      email: null,
      phone: null,
      mobile: null,
      birthday: null,
      linkedin_url: null,
      notes: null,
      is_primary: false,
    });

    const row = getDb()
      .prepare("SELECT is_primary FROM contacts WHERE id = ?")
      .get(id) as { is_primary: number };
    expect(row.is_primary).toBe(0);
  });

  it("retorna undefined e não altera dados para contato inexistente", async () => {
    const totalBefore = (
      getDb().prepare("SELECT COUNT(*) AS total FROM contacts").get() as {
        total: number;
      }
    ).total;

    await expect(
      updateContact("missing-contact", { full_name: "Fantasma", is_primary: true }),
    ).resolves.toBeUndefined();
    expect(
      (getDb().prepare("SELECT COUNT(*) AS total FROM contacts").get() as {
        total: number;
      }).total,
    ).toBe(totalBefore);
  });
});

describe("soft delete de contatos", () => {
  function contactId(fullName: string) {
    return (
      getDb()
        .prepare("SELECT id FROM contacts WHERE full_name = ?")
        .get(fullName) as { id: string }
    ).id;
  }

  function companyId(companyName: string) {
    return (
      getDb()
        .prepare("SELECT id FROM companies WHERE company_name = ?")
        .get(companyName) as { id: string }
    ).id;
  }

  function isActive(id: string) {
    return (
      getDb()
        .prepare("SELECT is_active FROM contacts WHERE id = ?")
        .get(id) as { is_active: number }
    ).is_active;
  }

  it("cria contato ativo e o expõe com is_active booleano", async () => {
    const contact = await createContact({
      company_id: companyId("Aurora Tecnologia Ltda."),
      full_name: "Contato Ativo",
    });

    expect(contact!.is_active).toBe(1);
    const stored = await getContact(contact!.id);
    expect(stored).toMatchObject({ full_name: "Contato Ativo", is_active: true });
    expect(typeof stored!.is_active).toBe("boolean");
    expect(
      (await listContacts("Contato Ativo", null)).map((item) => item.full_name),
    ).toEqual(["Contato Ativo"]);
  });

  it("lista desativados somente com includeInactive e não os encontra na busca padrão", async () => {
    const rafael = contactId("Rafael Mendes");
    await deactivateContact(rafael);

    const active = await listContacts(null, null);
    expect(active.map((contact) => contact.full_name)).not.toContain("Rafael Mendes");
    expect(active.every((contact) => contact.is_active === true)).toBe(true);

    const all = await listContacts(null, null, true);
    const inactive = all.find((contact) => contact.full_name === "Rafael Mendes")!;
    expect(inactive.is_active).toBe(false);
    expect(typeof inactive.is_active).toBe("boolean");

    expect(await listContacts("rafael", null)).toEqual([]);
    expect(
      (await listContacts("rafael", null, true)).map((contact) => contact.full_name),
    ).toEqual(["Rafael Mendes"]);
  });

  it("retorna contato desativado em getContact preservando os dados", async () => {
    const id = contactId("Mariana Costa");
    await deactivateContact(id);

    const contact = await getContact(id);

    expect(contact).toMatchObject({
      id,
      full_name: "Mariana Costa",
      company_name: "Aurora Tecnologia Ltda.",
      is_active: false,
    });
  });

  it("desativa de forma idempotente e sinaliza contato inexistente", async () => {
    const id = contactId("Rafael Mendes");

    await expect(deactivateContact(id)).resolves.toBe(true);
    expect(isActive(id)).toBe(0);
    await expect(deactivateContact(id)).resolves.toBe(true);
    expect(isActive(id)).toBe(0);

    await expect(deactivateContact("missing-contact")).resolves.toBe(false);
  });

  it("reativa de forma idempotente e sinaliza contato inexistente", async () => {
    const id = contactId("Rafael Mendes");
    await deactivateContact(id);

    await expect(reactivateContact(id)).resolves.toBe(true);
    expect(isActive(id)).toBe(1);
    await expect(reactivateContact(id)).resolves.toBe(true);
    expect(isActive(id)).toBe(1);

    await expect(reactivateContact("missing-contact")).resolves.toBe(false);
  });

  it("updateContact não reativa contato desativado", async () => {
    const id = contactId("Rafael Mendes");
    await deactivateContact(id);

    const updated = await updateContact(id, {
      full_name: "Rafael Mendes Silva",
      job_title: "Gerente",
      is_primary: true,
    });

    expect(updated).toMatchObject({
      id,
      full_name: "Rafael Mendes Silva",
      is_active: false,
    });
    expect(isActive(id)).toBe(0);
    expect(await getContact(id)).toMatchObject({
      full_name: "Rafael Mendes Silva",
      is_active: false,
    });
    expect(
      (await listContacts(null, null)).map((contact) => contact.full_name),
    ).not.toContain("Rafael Mendes Silva");
    expect(
      (await listContacts("Rafael Mendes Silva", null, true)).map(
        (contact) => contact.full_name,
      ),
    ).toEqual(["Rafael Mendes Silva"]);
  });
});
