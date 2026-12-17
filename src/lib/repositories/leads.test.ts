import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import {
  createLead,
  createLeadReference,
  getLead,
  listLeadStatusHistory,
  listLeadReferences,
  listLeads,
  updateLead,
} from "./leads";

// industries e segments começam vazias (sem seed), então os testes criam uma
// entrada de cada para satisfazer as FKs NOT NULL de `leads`.
const industryId = "industry-tecnologia";
const segmentId = "segment-enterprise";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM leads; DELETE FROM events; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
  );
}

function baseLead(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: randomUUID(),
    company_name: "Empresa Base Ltda.",
    trade_name: "Base",
    tax_id: "12345678000190",
    industry_id: industryId,
    segment_id: segmentId,
    revenue_band: "Até R$ 10 milhões",
    employee_band: "1-50",
    street: "Rua Teste",
    street_number: "100",
    neighborhood: "Centro",
    city_id: "city-sao-paulo",
    state: "SP",
    postal_code: "01000-000",
    country_id: "country-brasil",
    lead_source_id: "lead-source-site",
    contact_first_name: null,
    contact_last_name: null,
    contact_phone: null,
    contact_email: null,
    contact_job_title_id: null,
    status: "Novo",
    disqualification_reason: null,
    opportunity_id: null,
    converted_at: null,
    budget: null,
    is_active: 1,
    ...overrides,
  };
}

function insertLead(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const row = baseLead(overrides);
  getDb()
    .prepare(
      `INSERT INTO leads (id, company_name, trade_name, tax_id, industry_id, segment_id,
         revenue_band, employee_band, street, street_number, neighborhood, city_id, state,
         postal_code, country_id, lead_source_id, contact_first_name, contact_last_name,
         contact_phone, contact_email, contact_job_title_id, status, disqualification_reason,
         opportunity_id, converted_at, budget, is_active)
       VALUES (@id, @company_name, @trade_name, @tax_id, @industry_id, @segment_id,
         @revenue_band, @employee_band, @street, @street_number, @neighborhood, @city_id, @state,
         @postal_code, @country_id, @lead_source_id, @contact_first_name, @contact_last_name,
         @contact_phone, @contact_email, @contact_job_title_id, @status,
         @disqualification_reason, @opportunity_id, @converted_at, @budget, @is_active)`,
    )
    .run(row);
  return row;
}

function insertOpportunity(): string {
  const companyId = randomUUID();
  const contactId = randomUUID();
  getDb()
    .prepare("INSERT INTO companies (id, company_name) VALUES (?, ?)")
    .run(companyId, "Cliente do Lead Teste");
  getDb()
    .prepare(
      "INSERT INTO contacts (id, company_id, full_name) VALUES (?, ?, ?)",
    )
    .run(contactId, companyId, "Contato do Lead Teste");
  const opportunityId = randomUUID();
  getDb()
    .prepare(
      "INSERT INTO opportunities (id, name, company_id, contact_id) VALUES (?, ?, ?, ?)",
    )
    .run(opportunityId, "Oportunidade do Lead Teste", companyId, contactId);
  return opportunityId;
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

describe("listLeads", () => {
  it("resume somente tarefas Agendada do contexto lead, incluindo atrasadas e compromisso legado", async () => {
    const first = insertLead();
    const other = insertLead();
    const empty = insertLead();
    const companyId = randomUUID();
    getDb()
      .prepare("INSERT INTO companies (id, company_name) VALUES (?, ?)")
      .run(companyId, "Empresa Teste");
    const task = (
      entityId: unknown,
      type: string,
      status: string,
      at: string,
      context = "lead",
    ) => {
      const id = randomUUID();
      getDb()
        .prepare(
          "INSERT INTO tasks (id, contact_type, subject, status, scheduled_at) VALUES (?, ?, 'Atividade', ?, ?)",
        )
        .run(id, type, status, at);
      getDb()
        .prepare(
          "INSERT INTO task_entity_links (task_id, entity_type, entity_id) VALUES (?, ?, ?)",
        )
        .run(id, context, entityId);
    };
    task(first.id, "Reunião", "Concluída", "2020-01-01T12:00:00Z");
    task(first.id, "Reunião", "Cancelada", "2020-01-02T12:00:00Z");
    task(first.id, "Reunião", "Agendada", "2026-12-12T12:00:00Z");
    task(first.id, "compromisso", "Agendada", "2026-12-11T12:00:00Z");
    task(first.id, "Ligar", "Agendada", "2026-01-01T10:00:00-03:00");
    task(first.id, "WhatsApp", "Agendada", "2026-01-01T12:00:00Z");
    task(other.id, "Reunião", "Agendada", "2025-01-01T12:00:00Z");
    task(companyId, "Reunião", "Agendada", "2020-01-01T12:00:00Z", "company");
    getDb()
      .prepare(
        "UPDATE leads SET next_interaction_date = '2020-01-01', next_interaction_time = '08:00' WHERE id = ?",
      )
      .run(empty.id);
    const rows = await listLeads(null, null);
    expect(rows.find((row) => row.id === first.id)).toMatchObject({
      next_activity_at: "2026-01-01T12:00:00Z",
      meeting_at: "2026-12-11T12:00:00Z",
    });
    expect(rows.find((row) => row.id === other.id)).toMatchObject({
      next_activity_at: "2025-01-01T12:00:00Z",
      meeting_at: "2025-01-01T12:00:00Z",
    });
    expect(rows.find((row) => row.id === empty.id)).toMatchObject({
      next_activity_at: null,
      meeting_at: null,
    });
  });

  it("retorna lista vazia quando não há leads", async () => {
    expect(await listLeads(null, null)).toEqual([]);
  });

  it("ordena por updated_at em ordem decrescente", async () => {
    const older = insertLead({ company_name: "Mais Antigo Ltda." });
    const newer = insertLead({ company_name: "Mais Recente Ltda." });
    getDb()
      .prepare("UPDATE leads SET updated_at = ? WHERE id = ?")
      .run("2026-01-01T00:00:00.000Z", older.id);
    getDb()
      .prepare("UPDATE leads SET updated_at = ? WHERE id = ?")
      .run("2026-02-01T00:00:00.000Z", newer.id);

    const rows = await listLeads(null, null);

    expect(rows.map((row) => row.company_name)).toEqual([
      "Mais Recente Ltda.",
      "Mais Antigo Ltda.",
    ]);
  });

  it("pagina em ordem estável, preserva filtros e não retorna campos do formulário", async () => {
    const first = insertLead({ company_name: "Alfa 1", status: "Novo" });
    const second = insertLead({ company_name: "Alfa 2", status: "Novo" });
    const third = insertLead({ company_name: "Alfa 3", status: "Novo" });
    insertLead({ company_name: "Beta", status: "Novo" });
    insertLead({ company_name: "Alfa inativo", is_active: 0 });
    const date = "2026-01-01T00:00:00.000Z";
    getDb().prepare("UPDATE leads SET updated_at = ?").run(date);
    const expected = [first.id, second.id, third.id].sort().reverse();
    const firstPage = await listLeads("alfa", ["Novo"], { limit: 2, offset: 0 });
    const lastPage = await listLeads("alfa", ["Novo"], { limit: 2, offset: 2 });
    expect([...firstPage, ...lastPage].map((row) => row.id)).toEqual(expected);
    expect(lastPage).toHaveLength(1);
    expect(firstPage[0]).toHaveProperty("lead_source");
    for (const field of ["street", "tax_id", "contact_phone", "next_activity_at", "meeting_at"])
      expect(firstPage[0]).not.toHaveProperty(field);
    expect(await listLeads("alfa", ["Qualificado"], { limit: 2, offset: 0 })).toEqual([]);
  });

  it("busca por razão social", async () => {
    insertLead({ company_name: "Alfa Beta Ltda." });

    const rows = await listLeads("alfa beta", null);

    expect(rows).toHaveLength(1);
    expect(rows[0].company_name).toBe("Alfa Beta Ltda.");
  });

  it("busca por nome fantasia", async () => {
    insertLead({ trade_name: "Fantasia Zeta" });

    expect(await listLeads("fantasia", null)).toHaveLength(1);
  });

  it("busca por nome e sobrenome do contato ignorando acentos e caixa", async () => {
    insertLead({ contact_first_name: "João", contact_last_name: "Silva" });

    expect(await listLeads("joao", null)).toHaveLength(1);
    expect(await listLeads("SILVA", null)).toHaveLength(1);
  });

  it("busca por CNPJ", async () => {
    insertLead({ tax_id: "99988877766655" });

    expect(await listLeads("888777", null)).toHaveLength(1);
  });

  it("filtra por um ou vários status", async () => {
    insertLead({ status: "Novo" });
    insertLead({ status: "Em contato" });
    insertLead({ status: "Qualificando" });

    expect(await listLeads(null, ["Em contato"])).toHaveLength(1);
    expect(await listLeads(null, ["Novo", "Qualificando"])).toHaveLength(2);
    expect(await listLeads(null, [])).toHaveLength(3);
  });

  it("não lista leads desativados (is_active = 0)", async () => {
    insertLead({ company_name: "Inativo Ltda.", is_active: 0 });
    insertLead({ company_name: "Ativo Ltda." });

    const rows = await listLeads(null, null);

    expect(rows).toHaveLength(1);
    expect(rows[0].company_name).toBe("Ativo Ltda.");
  });

  it("resolve os nomes das referências via LEFT JOIN", async () => {
    insertLead({ lead_source_id: "lead-source-linkedin" });

    const rows = await listLeads(null, null);

    expect(rows[0]).toMatchObject({
      lead_source: "LinkedIn",
      industry: "Tecnologia",
      segment: "Enterprise",
      city: "São Paulo",
      country: "Brasil",
    });
  });
});

describe("restrições do schema", () => {
  it("rejeita status inválido", () => {
    expect(() => insertLead({ status: "Inválido" })).toThrow(/status/);
  });

  it("exige motivo quando o lead está desqualificado", () => {
    expect(() =>
      insertLead({ status: "Desqualificado", disqualification_reason: null }),
    ).toThrow(/disqualification_reason/);
  });

  it("proíbe motivo de desqualificação quando o status não é Desqualificado", () => {
    expect(() =>
      insertLead({ status: "Novo", disqualification_reason: "Prazo" }),
    ).toThrow(/disqualification_reason/);
  });

  it("exige opportunity_id e converted_at quando o status é Qualificado", () => {
    expect(() => insertLead({ status: "Qualificado" })).toThrow(
      /conversion_biconditional/,
    );
  });

  it("proíbe opportunity_id/converted_at quando o status não é Qualificado", () => {
    const opportunityId = insertOpportunity();

    expect(() =>
      insertLead({
        opportunity_id: opportunityId,
        converted_at: "2026-01-01T00:00:00.000Z",
      }),
    ).toThrow(/conversion_biconditional/);
  });

  it("impede dois leads com a mesma oportunidade", () => {
    const opportunityId = insertOpportunity();
    insertLead({
      status: "Qualificado",
      opportunity_id: opportunityId,
      converted_at: "2026-01-01T00:00:00.000Z",
    });

    expect(() =>
      insertLead({
        status: "Qualificado",
        opportunity_id: opportunityId,
        converted_at: "2026-01-01T00:00:00.000Z",
      }),
    ).toThrow(/UNIQUE/);
  });

  it("rejeita budget negativo", () => {
    expect(() => insertLead({ budget: "-100" })).toThrow(/nonnegative/);
  });

  it("rejeita cargo inexistente em job_titles", () => {
    expect(() =>
      insertLead({ contact_job_title_id: "job-title-inexistente" }),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe("listLeadReferences", () => {
  it("devolve as seis listas de referência", async () => {
    const references = await listLeadReferences();

    expect(Object.keys(references).sort()).toEqual([
      "cities",
      "countries",
      "industries",
      "job_titles",
      "lead_sources",
      "segments",
    ]);
  });

  it("traz os seeds de cidade, país, cargo e origem", async () => {
    const references = await listLeadReferences();

    expect(references.cities).toContainEqual({
      id: "city-sao-paulo",
      name: "São Paulo",
    });
    expect(references.countries).toContainEqual({
      id: "country-brasil",
      name: "Brasil",
    });
    expect(references.job_titles).toContainEqual({
      id: "job-title-gerente-de-ti",
      name: "Gerente de TI",
    });
    expect(references.lead_sources).toContainEqual({
      id: "lead-source-outro",
      name: "Outro",
    });
  });

  it("ordena as listas em português", async () => {
    getDb()
      .prepare("INSERT INTO countries (id, name) VALUES (?, ?)")
      .run("country-austria-teste", "Áustria");

    const references = await listLeadReferences();
    const names = references.countries.map((country) => country.name);

    expect(names).toEqual(["Áustria", "Brasil", "México"]);

    getDb()
      .prepare("DELETE FROM countries WHERE id = ?")
      .run("country-austria-teste");
  });
});

describe("createLeadReference", () => {
  it("cria a opção e devolve id e nome", async () => {
    const created = await createLeadReference("industries", "Saúde");

    expect(created).toMatchObject({ name: "Saúde" });
    expect(created?.id).toBeTruthy();
    expect(
      getDb()
        .prepare("SELECT name FROM industries WHERE id = ?")
        .get(created?.id),
    ).toEqual({ name: "Saúde" });

    getDb().prepare("DELETE FROM industries WHERE id = ?").run(created?.id);
  });

  it("grava o nome sem espaços nas pontas", async () => {
    const created = await createLeadReference("segments", "  Varejo  ");

    expect(created?.name).toBe("Varejo");

    getDb().prepare("DELETE FROM segments WHERE id = ?").run(created?.id);
  });

  it("devolve null quando a opção já existe", async () => {
    expect(await createLeadReference("cities", "São Paulo")).toBeNull();
  });
});

const validLead = (overrides: Record<string, unknown> = {}) => ({
  company_name: "Empresa Alfa Ltda.",
  trade_name: "Alfa",
  tax_id: "11222333000181",
  industry_id: industryId,
  segment_id: segmentId,
  revenue_band: "Até R$ 10 milhões",
  employee_band: "1-50",
  street: "Rua Teste",
  street_number: "100",
  neighborhood: "Centro",
  city_id: "city-sao-paulo",
  state: "SP",
  postal_code: "01000-000",
  country_id: "country-brasil",
  lead_source_id: "lead-source-site",
  ...overrides,
});

describe("createLead", () => {
  it("cria o lead em Novo e devolve o id", async () => {
    const created = await createLead(validLead());

    expect(created?.id).toBeTruthy();
    expect(
      getDb()
        .prepare("SELECT company_name, status, tax_id FROM leads WHERE id = ?")
        .get(created?.id),
    ).toEqual({
      company_name: "Empresa Alfa Ltda.",
      status: "Novo",
      tax_id: "11222333000181",
    });
    const history = await listLeadStatusHistory(created!.id);
    expect(history).toHaveLength(1);
    expect(history?.[0]).toMatchObject({
      from_status: null,
      to_status: "Novo",
      event_order: 1,
      changed_at: (await getLead(created!.id))?.created_at,
      disqualification_reason_snapshot: null,
    });
  });

  it("persiste os campos opcionais informados", async () => {
    const created = await createLead(
      validLead({
        contact_first_name: "Marina",
        contact_email: "marina@example.com",
        contact_job_title_id: "job-title-gerente-de-ti",
        budget: "1234.56",
        priority: "Alta",
        contact_same_address: 0,
        contact_street: "Rua do Contato",
        contact_street_number: "20",
        contact_neighborhood: "Centro",
        contact_city_id: "city-santo-andre",
        contact_postal_code: "09000-000",
        contact_country_id: "country-brasil",
      }),
    );

    expect(
      getDb()
        .prepare(
          `SELECT contact_first_name, contact_email, contact_job_title_id,
             budget, priority, contact_same_address, contact_city_id
           FROM leads WHERE id = ?`,
        )
        .get(created?.id),
    ).toEqual({
      contact_first_name: "Marina",
      contact_email: "marina@example.com",
      contact_job_title_id: "job-title-gerente-de-ti",
      budget: "1234.56",
      priority: "Alta",
      contact_same_address: 0,
      contact_city_id: "city-santo-andre",
    });
  });

  it("propaga violação de FK quando a referência não existe", async () => {
    await expect(
      createLead(validLead({ industry_id: "industry-inexistente" })),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe("getLead", () => {
  it("devolve o lead pelo id", async () => {
    const created = insertLead({ company_name: "Empresa Buscada Ltda." });

    const found = await getLead(String(created.id));

    expect(found?.company_name).toBe("Empresa Buscada Ltda.");
    expect(found?.status).toBe("Novo");
  });

  it("devolve null quando o lead não existe", async () => {
    expect(await getLead("lead-inexistente")).toBeNull();
  });
});

describe("updateLead", () => {
  it("edita campos e mantém o status atual", async () => {
    const created = await createLead(validLead());

    const updated = await updateLead(created!.id, {
      ...validLead({ company_name: "Empresa Editada Ltda." }),
      status: "Novo",
    });

    expect(updated?.company_name).toBe("Empresa Editada Ltda.");
    expect(updated?.status).toBe("Novo");
  });

  it("grava a mudança de status e o motivo da desqualificação", async () => {
    const created = await createLead(validLead());

    const updated = await updateLead(created!.id, {
      ...validLead(),
      status: "Desqualificado",
      disqualification_reason: "Prazo",
    });

    expect(updated?.status).toBe("Desqualificado");
    expect(updated?.disqualification_reason).toBe("Prazo");
    const history = await listLeadStatusHistory(created!.id);
    expect(history).toHaveLength(2);
    expect(history?.[1]).toMatchObject({
      from_status: "Novo",
      to_status: "Desqualificado",
      disqualification_reason_snapshot: "Prazo",
    });
  });

  it("preserva campos omitidos em atualização parcial sem criar transição", async () => {
    const created = await createLead(
      validLead({
        description: "Descrição preservada",
        contact_phone: "(11) 99999-0000",
      }),
    );

    await updateLead(created!.id, { company_name: "Nome atualizado" });

    const updated = await getLead(created!.id);
    expect(updated).toMatchObject({
      company_name: "Nome atualizado",
      description: "Descrição preservada",
      contact_phone: "(11) 99999-0000",
      status: "Novo",
    });
    expect(await listLeadStatusHistory(created!.id)).toHaveLength(1);
  });

  it("devolve o lead sem alterar o histórico quando não há campos para editar", async () => {
    const created = await createLead(validLead());

    await expect(updateLead(created!.id, {})).resolves.toMatchObject({
      id: created!.id,
      status: "Novo",
    });
    expect(await listLeadStatusHistory(created!.id)).toHaveLength(1);
  });

  it("lança conflito para transição de status não permitida", async () => {
    const created = await createLead(validLead());

    await expect(
      updateLead(created!.id, { status: "Qualificado" }),
    ).rejects.toMatchObject({ name: "LeadStatusTransitionConflictError" });
    expect((await getLead(created!.id))?.status).toBe("Novo");
    expect(await listLeadStatusHistory(created!.id)).toHaveLength(1);
  });

  it("não duplica evento quando o status é repetido", async () => {
    const created = await createLead(validLead());

    await updateLead(created!.id, { status: "Novo" });

    expect(await listLeadStatusHistory(created!.id)).toHaveLength(1);
  });

  it("mantém a sequência por evento quando o relógio do sistema recua", async () => {
    const created = await createLead(validLead());
    await updateLead(created!.id, { status: "Em contato" });
    await updateLead(created!.id, { status: "Qualificando" });

    getDb()
      .prepare(
        `UPDATE lead_status_history
         SET changed_at = '2020-01-01T00:00:00.000Z'
         WHERE lead_id = ? AND event_order = 3`,
      )
      .run(created!.id);

    const history = await listLeadStatusHistory(created!.id);
    expect(history?.map(({ event_order }) => event_order)).toEqual([1, 2, 3]);
    expect(Date.parse(history![2].changed_at)).toBeLessThan(
      Date.parse(history![1].changed_at),
    );
  });

  it("faz rollback do status quando não consegue gravar o evento", async () => {
    const created = await createLead(validLead());
    getDb().exec(
      `CREATE TRIGGER reject_lead_history
       BEFORE INSERT ON lead_status_history
       WHEN NEW.to_status = 'Em contato'
       BEGIN SELECT RAISE(ABORT, 'history write rejected'); END`,
    );

    await expect(
      updateLead(created!.id, { status: "Em contato" }),
    ).rejects.toThrow("history write rejected");

    expect((await getLead(created!.id))?.status).toBe("Novo");
    expect(await listLeadStatusHistory(created!.id)).toHaveLength(1);
    getDb().exec("DROP TRIGGER reject_lead_history");
  });

  it("devolve null quando o lead não existe", async () => {
    expect(
      await updateLead("lead-inexistente", { ...validLead(), status: "Novo" }),
    ).toBeNull();
  });
});
