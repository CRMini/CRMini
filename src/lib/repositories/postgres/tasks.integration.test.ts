import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { saoPauloDayRange } from "@/lib/task-date";
import type { CompaniesRepository, TasksRepository } from "../contracts";

// Teste real contra PostgreSQL, executado somente quando a variável aponta para
// um banco descartável. Exemplo:
//   CRM_TEST_POSTGRES_URL=postgres://test:test@127.0.0.1:55432/crm_test \
//     npx vitest run src/lib/repositories/postgres/tasks.integration.test.ts
const testUrl = process.env.CRM_TEST_POSTGRES_URL;
const schemaFile = path.join(
  process.cwd(),
  "database",
  "postgresql",
  "init.sql",
);

describe.runIf(Boolean(testUrl))("tasks no PostgreSQL real", () => {
  let client: Client;
  let repo: TasksRepository;
  let companiesRepo: CompaniesRepository;

  beforeAll(async () => {
    process.env.CRM_POSTGRES_URL = testUrl;
    client = new Client({ connectionString: testUrl });
    await client.connect();
    await client.query(fs.readFileSync(schemaFile, "utf8"));
    repo = (await import("./tasks")).postgresTasksRepository;
    companiesRepo = (await import("./companies")).postgresCompaniesRepository;
  });

  beforeEach(async () => {
    await client.query(
      "DELETE FROM events; DELETE FROM tasks; DELETE FROM leads; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies;",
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
    contactName = "Contato de Tarefas",
  ): Promise<{ companyId: string; contactId: string }> {
    const created = await companiesRepo.createCompany({
      company_name: companyName,
      contacts: [{ full_name: contactName, is_primary: true }],
    });
    const { rows } = await client.query<{ id: string }>(
      "SELECT id FROM contacts WHERE company_id = $1",
      [created.id],
    );
    return { companyId: created.id, contactId: rows[0].id };
  }

  const baseTask = (companyId: string, contactId: string) => ({
    contact_type: "Tarefa",
    subject: "  Retornar proposta  ",
    description: null,
    scheduled_at: "2026-10-12T09:00:00-03:00",
    company_id: companyId,
    contact_id: contactId,
  });

  describe("createTask", () => {
    it("cria tarefa com assunto limpo e instante normalizado em UTC", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      const created = await repo.createTask(baseTask(companyId, contactId));

      expect(created!.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(created!.subject).toBe("Retornar proposta");
      expect(created!.scheduled_at).toBe("2026-10-12T12:00:00.000Z");
      expect(created!.status).toBe("Agendada");
      expect(created!.duration_minutes).toBeNull();
      expect(created!.display_status).toBe("Atrasada");
      expect(created).toMatchObject({
        context: { type: "company", id: companyId },
        related_contact_id: contactId,
        context_name: "Empresa de Tarefas Ltda.",
      });
    });

    it("persiste duração e responsável, e lê a descrição do contato", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      await client.query("UPDATE contacts SET notes = $1 WHERE id = $2", ["Descrição fictícia", contactId]);
      const created = await repo.createTask({
        ...baseTask(companyId, contactId),
        duration_minutes: 45,
        responsible: "  Responsável de teste  ",
      });

      expect(created).toMatchObject({
        duration_minutes: 45,
        responsible: "Responsável de teste",
        contact_description: "Descrição fictícia",
      });
    });

    it("retorna null para cliente desativado", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      await companiesRepo.deactivateCompany(companyId);
      expect(await repo.createTask(baseTask(companyId, contactId))).toBeNull();
    });

    it("retorna null para contato de outro cliente", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      const other = await createCompany(
        "Outra Empresa Ltda.",
        "Contato Alheio",
      );
      expect(
        await repo.createTask({
          ...baseTask(companyId, contactId),
          contact_id: other.contactId,
        }),
      ).toBeNull();
    });

    it("rejeita assunto vazio pela constraint do schema", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      await expect(
        repo.createTask({ ...baseTask(companyId, contactId), subject: "   " }),
      ).rejects.toThrow(/subject/);
    });
  });

  describe("listTasks", () => {
    beforeEach(async () => {
      // Limites do dia civil 2026-10-12 em São Paulo: 03:00Z até 03:00Z do dia seguinte.
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      await repo.createTask({
        ...baseTask(companyId, contactId),
        subject: "Antes do dia",
        scheduled_at: "2026-10-12T02:59:59.000Z",
      });
      await repo.createTask({
        ...baseTask(companyId, contactId),
        subject: "No início do dia",
        scheduled_at: "2026-10-12T03:00:00.000Z",
      });
      await repo.createTask({
        ...baseTask(companyId, contactId),
        subject: "No fim do dia",
        scheduled_at: "2026-10-13T02:59:59.000Z",
      });
      await repo.createTask({
        ...baseTask(companyId, contactId),
        subject: "No dia seguinte",
        scheduled_at: "2026-10-13T03:00:00.000Z",
      });
    });

    it("gera opções compactas e filtra contexto e atividade no SQL", async () => {
      const { start, end } = saoPauloDayRange("2026-10-12");
      const options = await repo.listTaskContextOptions(start, end);
      expect(options).toHaveLength(1);
      expect(options[0]).toMatchObject({ type: "company", label: "Empresa de Tarefas Ltda." });
      const rows = await repo.listTasks(start, end, null, null, null, null, {
        limit: 1, offset: 0, contextType: "company", contextId: options[0].id, contactType: "Tarefa",
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].context).toEqual({ type: "company", id: options[0].id });
      expect(await repo.listTasks(start, end, null, null, null, null, {
        limit: 1, offset: 0, contextType: "contact", contextId: options[0].id, contactType: "Tarefa",
      })).toEqual([]);
    });

    it("pagina e desempata no banco sem alterar filtros de dia e status", async () => {
      const { start, end } = saoPauloDayRange("2026-10-12");
      const all = await repo.listTasks(start, end, null);
      const first = await repo.listTasks(start, end, null, null, null, null, { limit: 1, offset: 0 });
      const last = await repo.listTasks(start, end, null, null, null, null, { limit: 1, offset: 1 });
      expect([...first, ...last].map((row) => row.id)).toEqual(all.map((row) => row.id));
      expect(await repo.listTasks(start, end, "Concluída", null, null, null, { limit: 2, offset: 0 }))
        .toEqual([]);
      expect(await repo.listTasks(start, end, null, null, null, null, { limit: 1, offset: 2 }))
        .toEqual([]);
    });

    it("filtra pelo dia civil de São Paulo sem deslocar instantes", async () => {
      const { start, end } = saoPauloDayRange("2026-10-12");
      const tasks = await repo.listTasks(start, end, null);

      expect(tasks.map((task) => task.subject)).toEqual([
        "No início do dia",
        "No fim do dia",
      ]);
    });

    it("lista tudo sem filtro de data e aplica filtro de status", async () => {
      expect(await repo.listTasks(null, null, null)).toHaveLength(4);

      const { start, end } = saoPauloDayRange("2026-10-12");
      expect(await repo.listTasks(start, end, "Concluída")).toHaveLength(0);
      expect(await repo.listTasks(start, end, "Agendada")).toHaveLength(0);
      expect(await repo.listTasks(start, end, "Atrasada")).toHaveLength(2);

      const { companyId, contactId } = await createCompany(
        "Empresa Futura Ltda.",
      );
      await repo.createTask({
        ...baseTask(companyId, contactId),
        subject: "Atividade futura",
        scheduled_at: new Date(
          Date.now() + 365 * 24 * 60 * 60 * 1000,
        ).toISOString(),
      });
      expect(
        (await repo.listTasks(null, null, "Agendada")).map(
          (task) => task.subject,
        ),
      ).toEqual(["Atividade futura"]);
    });

    it("deriva Atrasada sem persistir o estado", async () => {
      const overdue = await repo.listTasks(null, null, "Atrasada");

      expect(overdue.map((task) => task.subject)).toEqual([
        "Antes do dia",
        "No início do dia",
        "No fim do dia",
        "No dia seguinte",
      ]);
      expect(overdue.every((task) => task.display_status === "Atrasada")).toBe(
        true,
      );
      expect(
        (
          await client.query<{ status: string }>(
            "SELECT DISTINCT status FROM tasks",
          )
        ).rows,
      ).toEqual([{ status: "Agendada" }]);
    });

    it("retorna dados do cliente e do contato vinculados", async () => {
      const { start, end } = saoPauloDayRange("2026-10-12");
      const tasks = await repo.listTasks(start, end, null);

      expect(tasks[0]).toMatchObject({
        company_name: "Empresa de Tarefas Ltda.",
        contact_name: "Contato de Tarefas",
      });
    });
  });

  it("ordena tarefas de Lead por criação e agrega o Lead convertido sem mover o vínculo", async () => {
    const { companyId, contactId } = await createCompany("Empresa convertida");
    await client.query(`
      INSERT INTO industries (id, name) VALUES ('industry-task-test', 'Indústria de teste');
      INSERT INTO segments (id, name) VALUES ('segment-task-test', 'Segmento de teste');
      INSERT INTO leads (id, company_name, trade_name, tax_id, industry_id, segment_id,
        revenue_band, employee_band, street, street_number, neighborhood, city_id, state,
        postal_code, country_id, lead_source_id)
      VALUES ('lead-task-test', 'Lead de teste', 'Lead de teste', '00000000000000',
        'industry-task-test', 'segment-task-test', 'Até R$ 10 milhões', '1-50',
        'Rua Fictícia', '1', 'Centro', 'city-sao-paulo', 'SP', '00000-000',
        'country-brasil', 'lead-source-site')
    `);
    const leadContext = { type: "lead", id: "lead-task-test" } as const;
    const input = {
      contact_type: "Tarefa",
      subject: "Acompanhar lead",
      scheduled_at: "2026-12-10T12:00:00Z",
    };
    const first = await repo.createTask({ ...input, context: leadContext });
    const second = await repo.createTask({ ...input, context: leadContext });
    await client.query(
      `UPDATE tasks SET created_at = $1, updated_at = $2 WHERE id = $3`,
      ["2020-01-01T00:00:00.000Z", "2030-01-01T00:00:00.000Z", first!.id],
    );

    expect((await repo.listTasks(null, null, null, leadContext.id)).map((row) => row.id))
      .toEqual([second!.id, first!.id]);
    expect(await repo.listTasks(null, null, null, null, companyId)).toEqual([]);

    await client.query(
      `INSERT INTO opportunities (id, name, company_id, contact_id)
       VALUES ('opp-task-test', 'Oportunidade de teste', $1, $2)`,
      [companyId, contactId],
    );
    await client.query(
      `UPDATE leads SET status = 'Qualificado', opportunity_id = 'opp-task-test',
       converted_at = '2026-12-10T12:00:00.000Z' WHERE id = $1`,
      [leadContext.id],
    );
    expect(await repo.listTasks(null, null, null, null, companyId)).toMatchObject([
      { id: first!.id, context: leadContext }, { id: second!.id, context: leadContext },
    ]);
    expect(await repo.listTasks(null, null, null, null, null, "opp-task-test")).toEqual([]);
  });

  describe("getTask e updateTask", () => {
    it("consulta, substitui os campos editáveis e preserva o contexto", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      const created = await repo.createTask(baseTask(companyId, contactId));

      const found = await repo.getTask(created!.id);
      expect(found).toMatchObject({
        id: created!.id,
        context: { type: "company", id: companyId },
        related_contact_id: contactId,
        context_name: "Empresa de Tarefas Ltda.",
      });
      expect(await repo.getTask("00000000-0000-4000-8000-000000000000")).toBeNull();

      const updated = await repo.updateTask(created!.id, {
        contact_type: "WhatsApp",
        subject: "Retornar proposta agora",
        scheduled_at: "2026-10-13T10:00:00-03:00",
        duration_minutes: 30,
        responsible: "Responsável fictício",
      });

      expect(updated).toMatchObject({
        id: created!.id,
        contact_type: "WhatsApp",
        subject: "Retornar proposta agora",
        scheduled_at: "2026-10-13T13:00:00.000Z",
        duration_minutes: 30,
        responsible: "Responsável fictício",
        description: null,
        context: { type: "company", id: companyId },
        related_contact_id: contactId,
      });

      const withoutOptionals = await repo.updateTask(created!.id, {
        contact_type: "Tarefa",
        subject: "Retornar proposta",
        scheduled_at: "2026-10-12T09:00:00-03:00",
      });
      expect(withoutOptionals).toMatchObject({
        description: null,
        duration_minutes: null,
        responsible: null,
        context: { type: "company", id: companyId },
      });

      expect(
        await repo.updateTask("00000000-0000-4000-8000-000000000000", {
          contact_type: "Tarefa",
          subject: "Sem tarefa",
          scheduled_at: "2026-10-12T09:00:00-03:00",
        }),
      ).toBeNull();
    });
  });

  describe("updateTaskStatus", () => {
    it.each(["Concluída", "Cancelada"])("bloqueia edição e transição depois de %s", async (status) => {
      const { companyId, contactId } = await createCompany("Empresa de teste");
      const task = await repo.createTask(baseTask(companyId, contactId));
      const changed = await repo.updateTaskStatus(task!.id, status);
      expect(changed).toMatchObject({ status, status_changed_at: expect.any(String) });
      await expect(repo.updateTask(task!.id, { ...baseTask(companyId, contactId), subject: "Outro assunto" })).resolves.toBeNull();
      await expect(repo.updateTaskStatus(task!.id, status === "Concluída" ? "Cancelada" : "Concluída")).resolves.toBeNull();
      await expect(repo.updateTaskStatus(task!.id, status)).resolves.toMatchObject({
        status_changed_at: changed!.status_changed_at,
        updated_at: changed!.updated_at,
      });
    });

    it("alterna o status e retorna null para inexistente", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      const created = await repo.createTask(baseTask(companyId, contactId));

      const updated = await repo.updateTaskStatus(created!.id, "Concluída");
      expect(updated).toMatchObject({
        id: created!.id,
        status: "Concluída",
        display_status: "Concluída",
      });

      expect(
        await repo.updateTaskStatus(
          "00000000-0000-4000-8000-000000000000",
          "Cancelada",
        ),
      ).toBeNull();
    });
  });
});
