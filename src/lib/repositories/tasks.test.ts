import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "@/lib/db";
import { saoPauloDayRange } from "@/lib/task-date";
import {
  createCompany,
  deactivateCompany,
} from "./sqlite/companies";
import { createOpportunity } from "./sqlite/opportunities";
import { createTask, getTask, listTasks, listTaskContextOptions, updateTask, updateTaskStatus } from "./sqlite/tasks";
import type { TaskContext } from "./contracts";

function cleanTables() {
  getDb().exec(
    "DELETE FROM tasks; DELETE FROM leads; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
  );
}

let companyId: string;
let contactId: string;
let otherCompanyId: string;
let opportunityId: string;
let leadId: string;

beforeEach(async () => {
  cleanTables();
  getDb()
    .prepare("INSERT OR IGNORE INTO industries (id, name) VALUES (?, ?)")
    .run("industry-tasks-test", "Indústria Fictícia");
  getDb()
    .prepare("INSERT OR IGNORE INTO segments (id, name) VALUES (?, ?)")
    .run("segment-tasks-test", "Segmento Fictício");

  const client = await createCompany({
    company_name: "Empresa de Tarefas Ltda.",
    contacts: [{ full_name: "Contato de Tarefas", is_primary: true }],
  });
  companyId = client.id;
  contactId = (
    getDb()
      .prepare("SELECT id FROM contacts WHERE company_id = ?")
      .get(companyId) as { id: string }
  ).id;

  const otherClient = await createCompany({
    company_name: "Outra Empresa de Tarefas S.A.",
    contacts: [{ full_name: "Outro Contato de Tarefas" }],
  });
  otherCompanyId = otherClient.id;

  const opportunity = await createOpportunity({
    name: "Oportunidade de Tarefas",
    company_id: companyId,
    contact_id: contactId,
  });
  opportunityId = String(opportunity!.id);

  leadId = "lead-tasks-fixture";
  getDb()
    .prepare(
      `INSERT INTO leads (
        id, company_name, trade_name, tax_id, industry_id, segment_id,
        revenue_band, employee_band, street, street_number, neighborhood,
        city_id, state, postal_code, country_id, lead_source_id,
        contact_first_name, contact_last_name
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )`,
    )
    .run(
      leadId,
      "Lead de Tarefas Ltda.",
      "Lead Tarefas",
      "00000000000000",
      "industry-tasks-test",
      "segment-tasks-test",
      "Até R$ 10 milhões",
      "1-50",
      "Rua Fictícia",
      "10",
      "Centro",
      "city-sao-paulo",
      "SP",
      "01000-000",
      "country-brasil",
      "lead-source-site",
      "Pessoa",
      "Lead",
    );
});

const baseTask = () => ({
  contact_type: "Tarefa",
  subject: "  Retornar proposta  ",
  description: null,
  scheduled_at: "2026-10-12T09:00:00-03:00",
  company_id: companyId,
  contact_id: contactId,
});

const taskWithContext = (context: TaskContext) => ({
  contact_type: "Tarefa",
  subject: "Retornar proposta",
  description: null,
  scheduled_at: "2026-10-12T09:00:00-03:00",
  context,
});

describe("createTask", () => {
  it("persiste o responsável e identifica a descrição do contato associado", async () => {
    getDb().prepare("UPDATE contacts SET notes = ? WHERE id = ?").run("Descrição fictícia", contactId);
    const task = await createTask({ ...baseTask(), responsible: "  Pessoa responsável  " });
    expect(task).toMatchObject({ responsible: "Pessoa responsável", contact_description: "Descrição fictícia" });
    await expect(updateTask(task!.id, { ...baseTask(), responsible: " " })).resolves.toMatchObject({ responsible: null });
  });
  it("cria tarefa com assunto limpo e instante normalizado em UTC", async () => {
    const created = (await createTask(baseTask())) as Record<string, unknown>;

    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.subject).toBe("Retornar proposta");
    expect(created.scheduled_at).toBe("2026-10-12T12:00:00.000Z");
    expect(created.status).toBe("Agendada");
    // O agendamento do caso é anterior ao relógio atual, então o estado
    // derivado exibido é `Atrasada` sem alterar o status persistido.
    expect(created.display_status).toBe("Atrasada");
    expect(created.duration_minutes).toBeNull();
  });

  it("persiste a duração estimada quando informada", async () => {
    const created = (await createTask({
      ...baseTask(),
      duration_minutes: 45,
    })) as Record<string, unknown>;

    expect(created.duration_minutes).toBe(45);
    expect(
      getDb()
        .prepare("SELECT duration_minutes FROM tasks WHERE id = ?")
        .get(created.id),
    ).toEqual({ duration_minutes: 45 });
  });

  it("mantém o contexto company recebido no payload legado", async () => {
    const created = (await createTask(baseTask())) as Record<string, any>;

    expect(created.context).toEqual({ type: "company", id: companyId });
    expect(created).toMatchObject({
      company_id: companyId,
      contact_id: contactId,
    });
    expect(
      getDb()
        .prepare("SELECT entity_type, entity_id FROM task_entity_links WHERE task_id = ?")
        .all(created.id),
    ).toEqual([{ entity_type: "company", entity_id: companyId }]);
    expect(
      getDb()
        .prepare("SELECT contact_id FROM task_contact_associations WHERE task_id = ?")
        .get(created.id),
    ).toEqual({ contact_id: contactId });
  });

  it("cria contexto company informado explicitamente", async () => {
    const created = (await createTask(
      {
        ...taskWithContext({ type: "company", id: companyId }),
        related_contact_id: contactId,
      },
    )) as Record<string, any>;

    expect(created.context).toEqual({ type: "company", id: companyId });
    expect(created.company_id).toBe(companyId);
    expect(created.contact_id).toBe(contactId);
  });

  it("cria contexto explícito de empresa sem contato relacionado", async () => {
    const created = (await createTask(
      taskWithContext({ type: "company", id: companyId }),
    )) as Record<string, any>;

    expect(created.context).toEqual({ type: "company", id: companyId });
    expect(created.company_id).toBe(companyId);
    expect(created.contact_id).toBeNull();
    expect(
      getDb()
        .prepare("SELECT count(*) AS count FROM task_contact_associations WHERE task_id = ?")
        .get(created.id),
    ).toEqual({ count: 0 });
  });

  it("cria contexto direto de contato e resolve os rótulos da empresa e contato", async () => {
    const created = (await createTask(
      taskWithContext({ type: "contact", id: contactId }),
    )) as Record<string, any>;
    const listed = (await listTasks(null, null, null)).find(
      (task) => task.id === created.id,
    )!;

    expect(created.context).toEqual({ type: "contact", id: contactId });
    expect(created).toMatchObject({
      company_id: companyId,
      contact_id: contactId,
    });
    expect(listed).toMatchObject({
      company_name: "Empresa de Tarefas Ltda.",
      contact_name: "Contato de Tarefas",
    });
  });

  it("cria contexto oportunidade e deriva os rótulos da oportunidade vinculada", async () => {
    const created = (await createTask(
      taskWithContext({ type: "opportunity", id: opportunityId }),
    )) as Record<string, any>;
    const listed = (await listTasks(null, null, null)).find(
      (task) => task.id === created.id,
    )!;

    expect(created.context).toEqual({ type: "opportunity", id: opportunityId });
    expect(created).toMatchObject({
      company_id: companyId,
      contact_id: contactId,
    });
    expect(listed).toMatchObject({
      company_name: "Empresa de Tarefas Ltda.",
      contact_name: "Contato de Tarefas",
    });
  });

  it("cria contexto de lead ativo e deriva os rótulos do lead", async () => {
    const created = (await createTask(
      taskWithContext({ type: "lead", id: leadId }),
    )) as Record<string, any>;
    const listed = (await listTasks(null, null, null)).find(
      (task) => task.id === created.id,
    )!;

    expect(created.context).toEqual({ type: "lead", id: leadId });
    expect(created).toMatchObject({
      company_id: null,
      contact_id: null,
    });
    expect(listed).toMatchObject({
      company_name: "Lead de Tarefas Ltda.",
      contact_name: "Pessoa Lead",
    });
  });

  it.each([
    ["empresa", { type: "company", id: "missing-company" }],
    ["contato", { type: "contact", id: "missing-contact" }],
    ["oportunidade", { type: "opportunity", id: "missing-opportunity" }],
    ["lead", { type: "lead", id: "missing-lead" }],
  ] as Array<[string, TaskContext]>)(
    "retorna null para contexto de %s inexistente",
    async (_label, context) => {
      await expect(createTask(taskWithContext(context))).resolves.toBeNull();
    },
  );

  it("rejeita associação empresa-contato incompatível nos formatos legado e explícito", async () => {
    const legacyTask = {
      ...baseTask(),
      company_id: otherCompanyId,
    };
    const explicitTask = {
      ...taskWithContext({ type: "company", id: otherCompanyId }),
      related_contact_id: contactId,
    };

    await expect(createTask(legacyTask)).resolves.toBeNull();
    await expect(createTask(explicitTask)).resolves.toBeNull();
  });

  it("retorna null para cliente desativado", async () => {
    await deactivateCompany(companyId);
    expect(await createTask(baseTask())).toBeNull();
  });

  it("retorna null para contato de outro cliente", async () => {
    const other = await createCompany({
      company_name: "Outra Empresa Ltda.",
      contacts: [{ full_name: "Contato Alheio" }],
    });
    const otherContactId = (
      getDb()
        .prepare("SELECT id FROM contacts WHERE company_id = ?")
        .get(other.id) as { id: string }
    ).id;

    await expect(
      createTask({
        ...taskWithContext({ type: "company", id: companyId }),
        related_contact_id: otherContactId,
      }),
    ).resolves.toBeNull();
  });

  it("retorna null para contato e lead desativados", async () => {
    getDb().prepare("UPDATE contacts SET is_active = 0 WHERE id = ?").run(contactId);
    getDb().prepare("UPDATE leads SET is_active = 0 WHERE id = ?").run(leadId);

    await expect(
      createTask(taskWithContext({ type: "contact", id: contactId })),
    ).resolves.toBeNull();
    await expect(
      createTask(taskWithContext({ type: "lead", id: leadId })),
    ).resolves.toBeNull();
  });

  it("rejeita assunto vazio pela constraint do schema", async () => {
    await expect(
      createTask({ ...baseTask(), subject: "   " }),
    ).rejects.toThrow(/subject/);
  });

  it("reverte tarefa e vínculo quando a associação opcional falha", async () => {
    getDb().exec(`
      CREATE TRIGGER fail_task_contact_association
      BEFORE INSERT ON task_contact_associations
      BEGIN
        SELECT RAISE(ABORT, 'association insert failed');
      END;
    `);

    try {
      await expect(createTask(baseTask())).rejects.toThrow(
        "association insert failed",
      );
      expect(
        getDb().prepare("SELECT count(*) AS count FROM tasks").get(),
      ).toEqual({ count: 0 });
      expect(
        getDb().prepare("SELECT count(*) AS count FROM task_entity_links").get(),
      ).toEqual({ count: 0 });
    } finally {
      getDb().exec("DROP TRIGGER fail_task_contact_association");
    }
  });

  it("remove vínculos em cascata ao excluir a tarefa", async () => {
    const created = (await createTask(baseTask())) as Record<string, unknown>;

    getDb().prepare("DELETE FROM tasks WHERE id = ?").run(created.id);

    expect(
      getDb()
        .prepare("SELECT count(*) AS count FROM task_entity_links WHERE task_id = ?")
        .get(created.id),
    ).toEqual({ count: 0 });
    expect(
      getDb()
        .prepare(
          "SELECT count(*) AS count FROM task_contact_associations WHERE task_id = ?",
        )
        .get(created.id),
    ).toEqual({ count: 0 });
  });
});

describe("compact task context options", () => {
  it("deduplica vínculos, conserva rótulos de cada tipo e limita pelo dia, sem retornar tarefas", async () => {
    const scheduled_at = "2026-10-12T03:00:00.000Z";
    for (const context of [
      { type: "company", id: companyId },
      { type: "company", id: companyId },
      { type: "contact", id: contactId },
      { type: "opportunity", id: opportunityId },
      { type: "lead", id: leadId },
    ] as TaskContext[]) {
      await createTask({ ...taskWithContext(context), scheduled_at });
    }
    await createTask({ ...taskWithContext({ type: "company", id: otherCompanyId }), scheduled_at: "2026-10-13T03:00:00.000Z" });
    const { start, end } = saoPauloDayRange("2026-10-12");
    expect(await listTaskContextOptions(start, end)).toEqual([
      { type: "company", id: companyId, label: "Empresa de Tarefas Ltda." },
      { type: "contact", id: contactId, label: "Contato de Tarefas" },
      { type: "lead", id: leadId, label: expect.any(String) },
      { type: "opportunity", id: opportunityId, label: "Oportunidade de Tarefas" },
    ]);
    expect(await listTaskContextOptions(null, null)).toHaveLength(5);
  });
});

describe("listTasks", () => {
  it("combina contexto, tipo, status e data antes do limite, sem alterar o array legado", async () => {
    const { start, end } = saoPauloDayRange("2026-10-12");
    await createTask({ ...baseTask(), subject: "Primeira", scheduled_at: start, contact_type: "Ligar" });
    const selected = await createTask({
      ...taskWithContext({ type: "contact", id: contactId }),
      subject: "Selecionada", scheduled_at: start, contact_type: "Ligar",
    });
    await createTask({ ...taskWithContext({ type: "contact", id: contactId }), subject: "Outra atividade", scheduled_at: start });
    await createTask({ ...taskWithContext({ type: "contact", id: contactId }), subject: "Outro dia", scheduled_at: end, contact_type: "Ligar" });
    const range = { limit: 1, offset: 0, contextType: "contact" as const, contextId: contactId, contactType: "Ligar" };
    expect((await listTasks(start, end, null, null, null, null, range)).map((row) => row.id)).toEqual([selected!.id]);
    expect(await listTasks(start, end, null, null, null, null, { ...range, offset: 1 })).toEqual([]);
    expect(await listTasks(start, end, "Concluída", null, null, null, range)).toEqual([]);
    expect((await listTasks(start, end, null)).map((row) => row.id)).toContain(selected!.id);
  });
  it("lista somente tarefas com vínculo direto à oportunidade solicitada", async () => {
    const linked = await createTask(taskWithContext({ type: "opportunity", id: opportunityId }));
    await createTask(taskWithContext({ type: "company", id: companyId }));
    await createTask(taskWithContext({ type: "contact", id: contactId }));
    const otherOpportunity = await createOpportunity({
      name: "Outra oportunidade",
      company_id: companyId,
      contact_id: contactId,
    });
    await createTask(taskWithContext({ type: "opportunity", id: String(otherOpportunity!.id) }));
    const rows = await listTasks(null, null, null, null, null, opportunityId);
    expect(rows.map((row) => row.id)).toEqual([linked!.id]);
    expect(await listTasks(null, null, null, null, null, "oportunidade-ausente")).toEqual([]);
  });

  it("filtra tarefas por empresa em qualquer contexto vinculado sem misturar Leads", async () => {
    const companyTask = await createTask(taskWithContext({ type: "company", id: companyId }));
    const contactTask = await createTask(taskWithContext({ type: "contact", id: contactId }));
    const leadTask = await createTask(taskWithContext({ type: "lead", id: leadId }));
    const rows = await listTasks(null, null, null, null, companyId);
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([companyTask!.id, contactTask!.id]));
    expect(rows.map((row) => row.id)).not.toContain(leadTask!.id);
    expect(await listTasks(null, null, null, null, "empresa-ausente")).toEqual([]);
  });

  it("apresenta na empresa tarefas de Lead convertido sem mover nem duplicar o vínculo histórico", async () => {
    const task = await createTask(taskWithContext({ type: "lead", id: leadId }));
    getDb().prepare(
      "UPDATE leads SET status = 'Qualificado', opportunity_id = ?, converted_at = ? WHERE id = ?",
    ).run(opportunityId, "2026-12-13T12:00:00.000Z", leadId);
    const rows = await listTasks(null, null, null, null, companyId);
    expect(rows.filter((row) => row.id === task!.id)).toHaveLength(1);
    expect(rows.find((row) => row.id === task!.id)).toMatchObject({
      company_id: companyId,
      context: { type: "lead", id: leadId },
    });
    expect(await listTasks(null, null, null, leadId)).toEqual([
      expect.objectContaining({ id: task!.id, context: { type: "lead", id: leadId } }),
    ]);
    expect(await listTasks(null, null, null, null, null, opportunityId)).toEqual([]);
  });

  it("ordena tarefas da empresa e da oportunidade pela atualização, não pelo agendamento", async () => {
    const input = taskWithContext({ type: "opportunity", id: opportunityId });
    const first = await createTask({ ...input, scheduled_at: "2029-01-01T00:00:00.000Z" });
    const second = await createTask({ ...input, scheduled_at: "2028-01-01T00:00:00.000Z" });
    const updateTimestamp = getDb().prepare("UPDATE tasks SET updated_at = ? WHERE id = ?");
    updateTimestamp.run("2026-12-14T12:30:00.000Z", first!.id);
    updateTimestamp.run("2026-12-14T12:00:00.000Z", second!.id);

    const companyTasks = await listTasks(null, null, null, null, companyId);
    const opportunityTasks = await listTasks(null, null, null, null, null, opportunityId);
    const expectedOrder = [first!.id, second!.id];
    const companyOrder = companyTasks
      .map((row) => row.id)
      .filter((id) => expectedOrder.includes(id));
    expect(companyOrder).toEqual(expectedOrder);
    expect(opportunityTasks.map((row) => row.id)).toEqual(expectedOrder);
  });

  it("filtra pelo vínculo com o Lead e ordena por criação, não agendamento", async () => {
    const task = taskWithContext({ type: "lead", id: leadId });
    const first = await createTask(task);
    await createTask(baseTask());
    const last = await createTask({ ...task, scheduled_at: "2029-01-01T00:00:00Z" });
    getDb().prepare("UPDATE tasks SET created_at = ?, updated_at = ? WHERE id = ?")
      .run("2020-01-01T00:00:00.000Z", "2030-01-01T00:00:00.000Z", first!.id);
    const rows = await listTasks(null, null, null, leadId);
    expect(rows.map(row => row.id)).toEqual([last!.id, first!.id]);
    expect(await listTasks(null, null, null, "outro")).toEqual([]);
    expect((await listTasks(null, null, null, leadId, null, null, { limit: 1, offset: 0 }))
      .map((row) => row.id)).toEqual([last!.id]);
    expect((await listTasks(null, null, null, leadId, null, null, { limit: 1, offset: 1 }))
      .map((row) => row.id)).toEqual([first!.id]);
  });

  beforeEach(async () => {
    // Limites do dia civil 2026-10-12 em São Paulo: 03:00Z até 03:00Z do dia seguinte.
    await createTask({
      ...baseTask(),
      subject: "Antes do dia",
      scheduled_at: "2026-10-12T02:59:59.000Z",
    });
    await createTask({
      ...baseTask(),
      subject: "No início do dia",
      scheduled_at: "2026-10-12T03:00:00.000Z",
    });
    await createTask({
      ...baseTask(),
      subject: "No fim do dia",
      scheduled_at: "2026-10-13T02:59:59.000Z",
    });
    await createTask({
      ...baseTask(),
      subject: "No dia seguinte",
      scheduled_at: "2026-10-13T03:00:00.000Z",
    });
  });

  it("filtra pelo dia civil de São Paulo sem deslocar instantes", async () => {
    const { start, end } = saoPauloDayRange("2026-10-12");
    const tasks = (await listTasks(start, end, null)) as Record<
      string,
      unknown
    >[];

    expect(tasks.map((task) => task.subject)).toEqual([
      "No início do dia",
      "No fim do dia",
    ]);
  });

  it("pagina a consulta SQL por data e contexto sem duplicar tarefas e desempata por id", async () => {
    const { start, end } = saoPauloDayRange("2026-10-12");
    const first = await createTask({ ...baseTask(), scheduled_at: start, subject: "Empatada" });
    const second = await createTask({ ...baseTask(), scheduled_at: start, subject: "Empatada" });
    getDb().prepare("UPDATE tasks SET updated_at = ? WHERE id IN (?, ?)").run(
      "2030-01-01T00:00:00.000Z", first!.id, second!.id,
    );
    const all = await listTasks(start, end, null, null, companyId);
    const pages = await Promise.all([0, 2].map((offset) =>
      listTasks(start, end, null, null, companyId, null, { limit: 2, offset }),
    ));
    expect(pages.flat().map((task) => task.id)).toEqual(all.map((task) => task.id));
    expect(all.filter((task) => task.id === first?.id || task.id === second?.id).map((task) => task.id))
      .toEqual([first!.id, second!.id].sort().reverse());
    expect(pages[0][0]).toMatchObject({ context: { type: "company", id: companyId }, display_status: expect.any(String) });
    expect(await listTasks(start, end, "Concluída", null, companyId, null, { limit: 2, offset: 0 })).toEqual([]);
    expect(await listTasks(start, end, null, null, companyId, null, { limit: 2, offset: 4 })).toEqual([]);
  });

  it("lista tudo sem filtro de data e aplica filtro de status", async () => {
    const all = (await listTasks(null, null, null)) as unknown[];
    expect(all).toHaveLength(4);

    const { start, end } = saoPauloDayRange("2026-10-12");
    const done = (await listTasks(start, end, "Concluída")) as unknown[];
    expect(done).toHaveLength(0);
  });

  it("filtra atrasadas sem persistir o estado derivado", async () => {
    getDb().exec("DELETE FROM tasks");
    await createTask({
      ...baseTask(),
      subject: "Vencida",
      scheduled_at: "2020-01-01T00:00:00.000Z",
    });
    await createTask({
      ...baseTask(),
      subject: "Futura",
      scheduled_at: "2999-01-01T00:00:00.000Z",
    });

    const overdue = (await listTasks(null, null, "Atrasada")) as Record<
      string,
      unknown
    >[];
    expect(overdue.map((task) => task.subject)).toEqual(["Vencida"]);
    expect(overdue[0].display_status).toBe("Atrasada");
    expect(
      getDb()
        .prepare("SELECT status FROM tasks WHERE subject = 'Vencida'")
        .get(),
    ).toEqual({ status: "Agendada" });

    const pending = (await listTasks(null, null, "Agendada")) as Record<
      string,
      unknown
    >[];
    expect(pending.map((task) => task.subject)).toEqual(["Futura"]);
  });

  it("retorna dados do cliente e do contato vinculados", async () => {
    const { start, end } = saoPauloDayRange("2026-10-12");
    const tasks = (await listTasks(start, end, null)) as Record<
      string,
      unknown
    >[];

    expect(tasks[0]).toMatchObject({
      company_name: "Empresa de Tarefas Ltda.",
      contact_name: "Contato de Tarefas",
    });
  });
});

describe("getTask e updateTask", () => {
  it("consulta uma tarefa existente e devolve null para inexistente", async () => {
    const created = (await createTask(baseTask())) as Record<string, any>;

    await expect(getTask(created.id)).resolves.toMatchObject({
      id: created.id,
      subject: "Retornar proposta",
      context: { type: "company", id: companyId },
      related_contact_id: contactId,
      context_name: "Empresa de Tarefas Ltda.",
    });
    await expect(
      getTask("00000000-0000-4000-8000-000000000000"),
    ).resolves.toBeNull();
  });

  it("substitui os campos editáveis e preserva o contexto", async () => {
    const created = (await createTask(baseTask())) as Record<string, any>;

    const updated = (await updateTask(created.id, {
      contact_type: "WhatsApp",
      subject: "  Retornar proposta agora  ",
      scheduled_at: "2026-10-13T10:00:00-03:00",
      duration_minutes: 30,
    })) as Record<string, any>;

    expect(updated).toMatchObject({
      id: created.id,
      contact_type: "WhatsApp",
      subject: "Retornar proposta agora",
      scheduled_at: "2026-10-13T13:00:00.000Z",
      duration_minutes: 30,
      status: "Agendada",
      context: { type: "company", id: companyId },
      related_contact_id: contactId,
    });
    expect(updated.description).toBeNull();
    expect(
      getDb()
        .prepare("SELECT entity_type, entity_id FROM task_entity_links WHERE task_id = ?")
        .get(created.id),
    ).toEqual({ entity_type: "company", entity_id: companyId });
    expect(
      getDb()
        .prepare("SELECT contact_id FROM task_contact_associations WHERE task_id = ?")
        .get(created.id),
    ).toEqual({ contact_id: contactId });
  });

  it("limpa descrição e duração quando omitidas no PUT", async () => {
    const created = (await createTask({
      ...baseTask(),
      description: "Detalhes antigos",
      duration_minutes: 60,
    })) as Record<string, any>;

    const updated = (await updateTask(created.id, {
      contact_type: "Tarefa",
      subject: "Retornar proposta",
      scheduled_at: "2026-10-12T09:00:00-03:00",
    })) as Record<string, any>;

    expect(updated.description).toBeNull();
    expect(updated.duration_minutes).toBeNull();
    expect(updated.context).toEqual({ type: "company", id: companyId });
  });

  it("devolve null para id inexistente", async () => {
    await expect(
      updateTask("00000000-0000-4000-8000-000000000000", {
        contact_type: "Tarefa",
        subject: "Sem tarefa",
        scheduled_at: "2026-10-12T09:00:00-03:00",
      }),
    ).resolves.toBeNull();
  });
});

describe("updateTaskStatus", () => {
  it("bloqueia edição e mudança de estado após a conclusão; repetir o status é idempotente", async () => {
    const created = (await createTask(baseTask())) as Record<string, unknown>;
    const id = created.id as string;
    expect(created.status_changed_at).toBeNull();
    const done = await updateTaskStatus(id, "Concluída");
    const completedAt = done!.status_changed_at;
    expect(completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    getDb().prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run("2020-01-01T00:00:00.000Z", id);
    await expect(updateTask(id, { ...baseTask(), subject: "Assunto editado" })).resolves.toBeNull();
    await expect(updateTaskStatus(id, "Cancelada")).resolves.toBeNull();
    expect(await getTask(id)).toMatchObject({ subject: "Retornar proposta", status_changed_at: completedAt });
    expect(await updateTaskStatus(id, "Concluída")).toMatchObject({ status_changed_at: completedAt, updated_at: "2020-01-01T00:00:00.000Z" });
    expect((await listTasks(null, null, "Concluída", null, companyId))[0].status_changed_at).toBe(completedAt);

    getDb().prepare("UPDATE tasks SET status_changed_at = NULL, updated_at = ? WHERE id = ?").run("2020-01-01T00:00:00.000Z", id);
    expect((await getTask(id))!.status_changed_at).toBeNull();
  });
  it("bloqueia edição e conclusão depois do cancelamento", async () => {
    const task = await createTask(baseTask());
    await expect(updateTaskStatus(task!.id, "Cancelada")).resolves.toMatchObject({ status: "Cancelada" });
    await expect(updateTask(task!.id, baseTask())).resolves.toBeNull();
    await expect(updateTaskStatus(task!.id, "Concluída")).resolves.toBeNull();
  });
  it("alterna o status e retorna null para inexistente", async () => {
    const created = (await createTask(baseTask())) as Record<string, unknown>;

    const updated = await updateTaskStatus(created.id as string, "Concluída");
    expect(updated).toMatchObject({ id: created.id, status: "Concluída" });

    expect(
      await updateTaskStatus("00000000-0000-4000-8000-000000000000", "Cancelada"),
    ).toBeNull();
  });
});
