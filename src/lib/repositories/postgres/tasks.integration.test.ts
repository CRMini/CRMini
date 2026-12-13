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

    it("persiste a duração estimada quando informada", async () => {
      const { companyId, contactId } = await createCompany(
        "Empresa de Tarefas Ltda.",
      );
      const created = await repo.createTask({
        ...baseTask(companyId, contactId),
        duration_minutes: 45,
      });

      expect(created!.duration_minutes).toBe(45);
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
      });

      expect(updated).toMatchObject({
        id: created!.id,
        contact_type: "WhatsApp",
        subject: "Retornar proposta agora",
        scheduled_at: "2026-10-13T13:00:00.000Z",
        duration_minutes: 30,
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
