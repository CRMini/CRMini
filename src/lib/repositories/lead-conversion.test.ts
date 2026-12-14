import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import { createTask, listTasks } from "./tasks";
import { createContact, getContact, listContacts, updateContact, deactivateContact, reactivateContact } from "./contacts";
import {
  convertLead,
  createLead,
  getLead,
  listLeadStatusHistory,
  updateLead,
} from "./leads";

const industryId = "industry-conversao";
const segmentId = "segment-conversao";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM lead_contacts; DELETE FROM leads; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
  );
}

const leadBody = (overrides: Record<string, unknown> = {}) => ({
  company_name: "Empresa Converte Ltda.",
  trade_name: "Converte",
  tax_id: "11222333000181",
  industry_id: industryId,
  segment_id: segmentId,
  revenue_band: "Até R$ 10 milhões",
  employee_band: "1-50",
  street: "Rua da Empresa",
  street_number: "10",
  complement: "Sala 1",
  neighborhood: "Centro",
  city_id: "city-sao-paulo",
  state: "SP",
  postal_code: "01000-000",
  country_id: "country-brasil",
  lead_source_id: "lead-source-site",
  contact_first_name: "Marina",
  contact_last_name: "Costa",
  contact_email: "marina@example.com",
  contact_phone: "(11) 90000-0001",
  contact_job_title_id: "job-title-gerente-de-ti",
  contact_same_address: 1,
  desired_solution: "Migração de ERP",
  identified_pain: "Sistemas legados",
  budget: "250000.00",
  ...overrides,
});

async function leadIn(
  status: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const created = await createLead(leadBody(overrides));
  await updateLead(created!.id, { ...leadBody(overrides), status });
  return created!.id;
}

beforeAll(() => {
  getDb()
    .prepare("INSERT OR IGNORE INTO industries (id, name) VALUES (?, ?)")
    .run(industryId, "Tecnologia");
  getDb()
    .prepare("INSERT OR IGNORE INTO segments (id, name) VALUES (?, ?)")
    .run(segmentId, "Enterprise");
});

beforeEach(() => {
  cleanTables();
});

describe("conversão do lead", () => {
  it("mantém os contatos vinculados ao Lead histórico após conversão sem alterar o consentimento", async () => {
    const id = await leadIn("Novo");
    const leadContact = await createContact({
      lead_id: id, full_name: "Pessoa Lead", address_mode: "headquarters",
      street: "Rua própria", owner_name: "Responsável",
    });
    const contactId = (leadContact as { id: string } | undefined)?.id;
    expect(contactId).toBeTruthy();
    expect(leadContact).toMatchObject({ lead_id: id, do_not_send: 1, address_mode: "headquarters" });
    expect(await getContact(contactId!)).toMatchObject({
      lead_id: id, street: "Rua da Empresa", own_street: "Rua própria", do_not_send: true,
    });
    expect((await listContacts("Pessoa Lead", null)).map((contact) => contact.id))
      .toEqual([contactId]);

    await updateContact(contactId!, { full_name: "Pessoa Lead", do_not_send: false });
    expect(await getContact(contactId!)).toMatchObject({
      owner_name: "Responsável", do_not_send: false, own_street: "Rua própria",
    });
    await deactivateContact(contactId!);
    expect(await listContacts("Pessoa Lead", null)).toEqual([]);
    expect(await listContacts("Pessoa Lead", null, true)).toHaveLength(1);
    await reactivateContact(contactId!);

    const converted = await convertLead(id, { name: "Projeto" });
    expect(converted).not.toBeNull();
    expect(await getContact(contactId!)).toMatchObject({ lead_id: id, do_not_send: false });
    expect(await createContact({ lead_id: id, full_name: "Novo após conversão" })).toBeUndefined();
    expect(await getContact(converted!.contact_id)).toMatchObject({
      company_id: converted!.company_id, do_not_send: true, full_name: "Marina Costa",
    });
    expect(getDb().prepare("SELECT count(*) AS total FROM lead_contacts WHERE lead_id = ?").get(id))
      .toEqual({ total: 1 });
    expect(getDb().prepare("SELECT count(*) AS total FROM contacts WHERE company_id = ?").get(converted!.company_id))
      .toEqual({ total: 1 });
  });

  it("mantém a tarefa no Lead e na lista geral sem duplicá-la após converter", async () => {
    const id = await leadIn("Novo");
    const context = { type: "lead", id } as const;
    const task = await createTask({
      context,
      subject: "Retorno",
      contact_type: "Ligar",
      scheduled_at: "2027-01-01T12:00:00Z",
    });
    expect(await convertLead(id, { name: "Projeto" })).not.toBeNull();
    const linked = await listTasks(null, null, null, id);
    expect(linked).toMatchObject([{ id: task!.id, context }]);
    expect(await listTasks(null, null, null)).toEqual(linked);
  });

  it("cria empresa, contato e oportunidade e promove o lead", async () => {
    const id = await leadIn("Em contato", {
      lead_source_id: "lead-source-site",
    });

    const result = await convertLead(id, { name: "Oportunidade ERP" });

    expect(result).not.toBeNull();
    expect(result?.company_id).toBeTruthy();
    expect(result?.contact_id).toBeTruthy();
    expect(result?.opportunity_id).toBeTruthy();

    const lead = await getLead(id);
    expect(lead?.status).toBe("Qualificado");
    expect(lead?.opportunity_id).toBe(result?.opportunity_id);
    expect(lead?.converted_at).toBeTruthy();

    const client = getDb()
      .prepare(
        "SELECT company_name, trade_name, tax_id, industry, segment, revenue_band, employee_band, neighborhood, lead_source, city, state FROM companies WHERE id = ?",
      )
      .get(result!.company_id);
    expect(client).toEqual({
      company_name: "Empresa Converte Ltda.",
      trade_name: "Converte",
      tax_id: "11222333000181",
      industry: "Tecnologia",
      segment: "Enterprise",
      revenue_band: "Até R$ 10 milhões",
      employee_band: "1-50",
      neighborhood: "Centro",
      lead_source: "Site",
      city: "São Paulo",
      state: "SP",
    });

    const contact = getDb()
      .prepare(
        "SELECT full_name, job_title, email, is_primary, street, city, state FROM contacts WHERE id = ?",
      )
      .get(result!.contact_id);
    expect(contact).toEqual({
      full_name: "Marina Costa",
      job_title: "Gerente de TI",
      email: "marina@example.com",
      is_primary: 1,
      street: "Rua da Empresa",
      city: "São Paulo",
      state: "SP",
    });

    const opportunity = getDb()
      .prepare(
        "SELECT name, status, customer_need, offered_solution, budget, budget_currency, notes, value, project_hours, currency, company_id, contact_id FROM opportunities WHERE id = ?",
      )
      .get(result!.opportunity_id);
    expect(opportunity).toEqual({
      name: "Oportunidade ERP",
      status: "Em andamento",
      customer_need: null,
      offered_solution: null,
      budget: null,
      budget_currency: null,
      notes: null,
      value: null,
      project_hours: null,
      currency: "BRL",
      company_id: result!.company_id,
      contact_id: result!.contact_id,
    });
  });

  it.each([
    ["lead-source-site", null, "Site"],
    ["lead-source-outro", "indicação local", "Outro — indicação local"],
    ["lead-source-outro", null, "Outro"],
  ])(
    "preserva origem %s com detalhe %s em empresa",
    async (sourceId, detail, expected) => {
      const id = await leadIn("Novo", {
        lead_source_id: sourceId,
        ...(sourceId === "lead-source-outro"
          ? { lead_source_other: detail ?? "detalhe removido" }
          : {}),
      });
      // Registro legado sem detalhe: a validação de novas entradas exige detalhe para Outro.
      if (sourceId === "lead-source-outro" && !detail) {
        getDb()
          .prepare("UPDATE leads SET lead_source_other = NULL WHERE id = ?")
          .run(id);
      }
      const result = await convertLead(id, { name: "Projeto" });
      expect(
        getDb()
          .prepare("SELECT lead_source, notes FROM companies WHERE id = ?")
          .get(result!.company_id),
      ).toEqual({ lead_source: expected, notes: null });
      expect((await getLead(id))?.lead_source_other).toBe(detail);
    },
  );

  it("persiste valor e horas opcionais informados sem copiar os demais dados do Lead", async () => {
    const id = await leadIn("Novo", { contact_history: "Anotação do Lead" });
    const result = await convertLead(id, {
      name: "Projeto",
      value: "1234.56",
      project_hours: "0",
    });

    expect(
      getDb()
        .prepare(
          "SELECT value, project_hours, budget, notes, customer_need, offered_solution FROM opportunities WHERE id = ?",
        )
        .get(result!.opportunity_id),
    ).toEqual({
      value: "1234.56",
      project_hours: "0",
      budget: null,
      notes: null,
      customer_need: null,
      offered_solution: null,
    });
  });

  it("usa o endereço do contato quando ele é diferente do da empresa", async () => {
    const id = await leadIn("Qualificando", {
      contact_same_address: 0,
      contact_street: "Rua do Contato",
      contact_street_number: "20",
      contact_neighborhood: "Vila",
      contact_city_id: "city-santo-andre",
      contact_state: "SP",
      contact_postal_code: "09000-000",
      contact_country_id: "country-brasil",
    });

    const result = await convertLead(id, {
      name: "Oportunidade Contato",
    });

    const contact = getDb()
      .prepare(
        "SELECT street, street_number, neighborhood, city, postal_code FROM contacts WHERE id = ?",
      )
      .get(result!.contact_id);
    expect(contact).toEqual({
      street: "Rua do Contato",
      street_number: "20",
      neighborhood: "Vila",
      city: "Santo André",
      postal_code: "09000-000",
    });
  });

  it("converte de Novo em uma única operação", async () => {
    const id = await leadIn("Novo");

    const result = await convertLead(id, { name: "Oportunidade" });

    expect(result).not.toBeNull();
    expect((await getLead(id))?.status).toBe("Qualificado");
    const history = await listLeadStatusHistory(id);
    expect(
      history?.map((event) => [event.from_status, event.to_status]),
    ).toEqual([
      [null, "Novo"],
      ["Novo", "Qualificado"],
    ]);
  });

  it("preserva motivo histórico ao converter um lead Desqualificado", async () => {
    const id = await leadIn("Desqualificado", {
      disqualification_reason: "Prazo",
    });

    await convertLead(id, { name: "Oportunidade" });

    expect((await getLead(id))?.disqualification_reason).toBeNull();
    const history = await listLeadStatusHistory(id);
    expect(history?.at(-1)).toMatchObject({
      from_status: "Desqualificado",
      to_status: "Qualificado",
      disqualification_reason_snapshot: "Prazo",
    });
  });

  it("não duplica a conversão nem o evento Qualificado", async () => {
    const id = await leadIn("Em contato");

    const first = await convertLead(id, { name: "Oportunidade" });
    const second = await convertLead(id, { name: "Outra oportunidade" });

    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect(getDb().prepare("SELECT count(*) c FROM companies").get()).toEqual({
      c: 1,
    });
    expect(
      getDb().prepare("SELECT count(*) c FROM opportunities").get(),
    ).toEqual({
      c: 1,
    });
    expect(
      (await listLeadStatusHistory(id))?.filter(
        (event) => event.to_status === "Qualificado",
      ),
    ).toHaveLength(1);
  });

  it("faz rollback da conversão inteira se não puder gravar o histórico", async () => {
    const id = await leadIn("Em contato");
    const linked = await createContact({ lead_id: id, full_name: "Contato histórico" });
    getDb().exec(
      `CREATE TRIGGER reject_conversion_history
       BEFORE INSERT ON lead_status_history
       WHEN NEW.to_status = 'Qualificado'
       BEGIN SELECT RAISE(ABORT, 'history write rejected'); END`,
    );

    await expect(convertLead(id, { name: "Oportunidade" })).rejects.toThrow(
      "history write rejected",
    );

    expect((await getLead(id))?.status).toBe("Em contato");
    expect(getDb().prepare("SELECT count(*) c FROM companies").get()).toEqual({
      c: 0,
    });
    expect(
      getDb().prepare("SELECT count(*) c FROM opportunities").get(),
    ).toEqual({
      c: 0,
    });
    expect(await listLeadStatusHistory(id)).toHaveLength(2);
    expect(await getContact((linked as { id: string }).id)).toMatchObject({
      lead_id: id, full_name: "Contato histórico",
    });
    expect(getDb().prepare("SELECT count(*) AS total FROM contacts").get()).toEqual({ total: 0 });
    getDb().exec("DROP TRIGGER reject_conversion_history");
  });

  it("devolve null quando o lead não existe", async () => {
    expect(await convertLead("lead-inexistente", { name: "X" })).toBeNull();
  });
});
