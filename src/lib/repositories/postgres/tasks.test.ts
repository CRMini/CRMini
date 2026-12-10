import { beforeEach, describe, expect, it, vi } from "vitest";

const { poolQuery, poolConnect, clientQuery, release } = vi.hoisted(() => ({
  poolQuery: vi.fn(),
  poolConnect: vi.fn(),
  clientQuery: vi.fn(),
  release: vi.fn(),
}));

vi.mock("./connection", () => ({
  getPostgresPool: () => ({ query: poolQuery, connect: poolConnect }),
}));

import { createTask, listTasks, updateTaskStatus } from "./tasks";

const validTask = {
  contact_type: "email",
  subject: "  Retornar proposta  ",
  description: null,
  scheduled_at: "2026-10-12T09:00:00-03:00",
};

const taskRow = (overrides: Record<string, unknown> = {}) => ({
  id: "task-1",
  contact_type: "email",
  subject: "Retornar proposta",
  description: null,
  scheduled_at: "2026-10-12T12:00:00.000Z",
  status: "Aberto",
  ...overrides,
});

function setConnectedClient() {
  poolConnect.mockResolvedValue({ query: clientQuery, release });
}

beforeEach(() => {
  poolQuery.mockReset();
  poolConnect.mockReset();
  clientQuery.mockReset();
  release.mockReset();
  setConnectedClient();
});

describe("tasks (PostgreSQL) sem banco real", () => {
  describe("createTask", () => {
    it.each([
      [
        "company",
        { type: "company", id: "company-1" },
        { rows: [{ id: "company-1" }] },
        { company_id: "company-1", contact_id: null },
        "FROM companies",
      ],
      [
        "contact",
        { type: "contact", id: "contact-1" },
        { rows: [{ id: "contact-1", company_id: "company-1" }] },
        { company_id: "company-1", contact_id: "contact-1" },
        "FROM contacts",
      ],
      [
        "opportunity",
        { type: "opportunity", id: "opportunity-1" },
        {
          rows: [
            {
              id: "opportunity-1",
              company_id: "company-1",
              contact_id: "contact-1",
            },
          ],
        },
        { company_id: "company-1", contact_id: "contact-1" },
        "FROM opportunities",
      ],
      [
        "lead",
        { type: "lead", id: "lead-1" },
        { rows: [{ id: "lead-1" }] },
        { company_id: null, contact_id: null },
        "FROM leads",
      ],
    ])(
      "cria tarefa com contexto %s",
      async (contextType, context, targetResult, legacyFields, targetSql) => {
        clientQuery.mockImplementation(async (sql: string) => {
          if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
          if (sql.includes(targetSql)) return targetResult;
          if (sql.includes("INSERT INTO tasks"))
            return { rows: [taskRow()] };
          return { rows: [] };
        });

        const result = await createTask({
          ...validTask,
          context,
        } as Parameters<typeof createTask>[0]);

        expect(result).toMatchObject({
          ...legacyFields,
          context,
          subject: "Retornar proposta",
          scheduled_at: "2026-10-12T12:00:00.000Z",
          status: "Aberto",
        });
        const taskInsert = clientQuery.mock.calls.find(([sql]) =>
          String(sql).includes("INSERT INTO tasks"),
        );
        expect(taskInsert?.[0]).toContain("INSERT INTO tasks");
        expect(taskInsert?.[0]).not.toContain("context_type");
        expect(taskInsert?.[1]).toEqual([
          expect.any(String),
          "email",
          "Retornar proposta",
          null,
          "2026-10-12T12:00:00.000Z",
        ]);
        expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
          "BEGIN",
          expect.stringContaining(targetSql),
          expect.stringContaining("INSERT INTO tasks"),
          expect.stringContaining("INSERT INTO task_entity_links"),
          "COMMIT",
        ]);
        expect(release).toHaveBeenCalledOnce();
      },
    );

    it("preserva o payload legado company_id/contact_id na associação", async () => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("FROM companies"))
          return { rows: [{ id: "company-1" }] };
        if (sql.includes("FROM contacts"))
          return { rows: [{ id: "contact-1" }] };
        if (sql.includes("INSERT INTO tasks")) return { rows: [taskRow()] };
        return { rows: [] };
      });

      const result = await createTask({
        ...validTask,
        company_id: "company-1",
        contact_id: "contact-1",
      });

      expect(result).toMatchObject({
        context: { type: "company", id: "company-1" },
        company_id: "company-1",
        contact_id: "contact-1",
      });
      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("FROM companies"),
        expect.stringContaining("FROM contacts"),
        expect.stringContaining("INSERT INTO tasks"),
        expect.stringContaining("INSERT INTO task_entity_links"),
        expect.stringContaining("INSERT INTO task_contact_associations"),
        "COMMIT",
      ]);
      expect(clientQuery.mock.calls.at(-2)?.[1]).toEqual([
        expect.any(String),
        "contact-1",
      ]);
    });

    it("cria contexto company sem contato relacionado", async () => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("FROM companies"))
          return { rows: [{ id: "company-1" }] };
        if (sql.includes("INSERT INTO tasks")) return { rows: [taskRow()] };
        return { rows: [] };
      });

      const result = await createTask({
        ...validTask,
        context: { type: "company", id: "company-1" },
      });

      expect(result).toMatchObject({
        context: { type: "company", id: "company-1" },
        company_id: "company-1",
        contact_id: null,
      });
      expect(
        clientQuery.mock.calls.some(([sql]) =>
          String(sql).includes("task_contact_associations"),
        ),
      ).toBe(false);
    });

    it("não conecta para contexto inválido", async () => {
      await expect(
        createTask({ ...validTask, context: { type: "lead", id: "" } }),
      ).resolves.toBeNull();
      expect(poolConnect).not.toHaveBeenCalled();
    });

    it("retorna null e faz rollback quando o alvo não existe/está inativo", async () => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("FROM leads")) return { rows: [] };
        return { rows: [] };
      });

      await expect(
        createTask({
          ...validTask,
          context: { type: "lead", id: "missing" },
        }),
      ).resolves.toBeNull();

      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("FROM leads"),
        "ROLLBACK",
      ]);
      expect(release).toHaveBeenCalledOnce();
    });

    it("retorna null quando contato relacionado não pertence à empresa", async () => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("FROM companies"))
          return { rows: [{ id: "company-1" }] };
        if (sql.includes("FROM contacts")) return { rows: [] };
        return { rows: [] };
      });

      await expect(
        createTask({
          ...validTask,
          context: { type: "company", id: "company-1" },
          related_contact_id: "other-company-contact",
        }),
      ).resolves.toBeNull();

      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("FROM companies"),
        expect.stringContaining("FROM contacts"),
        "ROLLBACK",
      ]);
      expect(clientQuery.mock.calls[2][1]).toEqual([
        "other-company-contact",
        "company-1",
      ]);
      expect(release).toHaveBeenCalledOnce();
    });

    it("faz rollback e libera conexão quando a gravação do vínculo falha", async () => {
      const failure = new Error("link insert failed");
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("FROM companies"))
          return { rows: [{ id: "company-1" }] };
        if (sql.includes("INSERT INTO tasks")) return { rows: [taskRow()] };
        if (sql.includes("INSERT INTO task_entity_links")) throw failure;
        return { rows: [] };
      });

      await expect(
        createTask({
          ...validTask,
          context: { type: "company", id: "company-1" },
        }),
      ).rejects.toBe(failure);

      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("FROM companies"),
        expect.stringContaining("INSERT INTO tasks"),
        expect.stringContaining("INSERT INTO task_entity_links"),
        "ROLLBACK",
      ]);
      expect(release).toHaveBeenCalledOnce();
    });
  });

  describe("listTasks", () => {
    it("faz LEFT JOIN estáticos e devolve contextos, rótulos e campos legacy", async () => {
      poolQuery.mockResolvedValue({
        rows: [
          taskRow({
            context_type: "company",
            context_id: "company-1",
            company_id: "company-1",
            contact_id: "contact-1",
            company_name: "Empresa Alfa",
            contact_name: "Pessoa Alfa",
          }),
          taskRow({
            id: "task-2",
            context_type: "company",
            context_id: "company-2",
            company_id: "company-2",
            contact_id: null,
            company_name: "Empresa sem contato",
            contact_name: null,
          }),
          taskRow({
            id: "task-3",
            context_type: "contact",
            context_id: "contact-2",
            company_id: "company-3",
            contact_id: "contact-2",
            company_name: "Empresa Beta",
            contact_name: "Pessoa Beta",
          }),
          taskRow({
            id: "task-4",
            context_type: "opportunity",
            context_id: "opportunity-1",
            company_id: "company-4",
            contact_id: "contact-4",
            company_name: "Empresa Gama",
            contact_name: "Pessoa Gama",
          }),
          taskRow({
            id: "task-5",
            context_type: "lead",
            context_id: "lead-1",
            company_id: null,
            contact_id: null,
            company_name: "Lead Delta Ltda.",
            contact_name: "Pessoa Delta",
          }),
        ],
      });

      const tasks = await listTasks("start", "end", "Aberto");
      const [sql, values] = poolQuery.mock.calls[0];

      expect(sql).toContain("LEFT JOIN task_entity_links");
      expect(sql).toContain("LEFT JOIN task_contact_associations");
      expect(sql).toContain("LEFT JOIN companies");
      expect(sql).toContain("LEFT JOIN contacts");
      expect(sql).toContain("LEFT JOIN opportunities");
      expect(sql).toContain("LEFT JOIN leads");
      expect(values).toEqual(["start", "end", "Aberto"]);
      expect(tasks.map((task) => task.context)).toEqual([
        { type: "company", id: "company-1" },
        { type: "company", id: "company-2" },
        { type: "contact", id: "contact-2" },
        { type: "opportunity", id: "opportunity-1" },
        { type: "lead", id: "lead-1" },
      ]);
      expect(
        tasks.map(
          ({ company_id, contact_id, company_name, contact_name }) => ({
            company_id,
            contact_id,
            company_name,
            contact_name,
          }),
        ),
      ).toEqual([
        {
          company_id: "company-1",
          contact_id: "contact-1",
          company_name: "Empresa Alfa",
          contact_name: "Pessoa Alfa",
        },
        {
          company_id: "company-2",
          contact_id: null,
          company_name: "Empresa sem contato",
          contact_name: null,
        },
        {
          company_id: "company-3",
          contact_id: "contact-2",
          company_name: "Empresa Beta",
          contact_name: "Pessoa Beta",
        },
        {
          company_id: "company-4",
          contact_id: "contact-4",
          company_name: "Empresa Gama",
          contact_name: "Pessoa Gama",
        },
        {
          company_id: null,
          contact_id: null,
          company_name: "Lead Delta Ltda.",
          contact_name: "Pessoa Delta",
        },
      ]);
      expect(tasks[0]).not.toHaveProperty("context_type");
      expect(tasks[0]).not.toHaveProperty("context_id");
    });
  });

  it("preserva o status legacy ao atualizar tarefa", async () => {
    poolQuery.mockResolvedValue({ rows: [{ id: "task-1", status: "Concluído" }] });

    await expect(updateTaskStatus("task-1", "Concluído")).resolves.toEqual({
      id: "task-1",
      status: "Concluído",
    });
    expect(poolQuery.mock.calls[0][1]).toEqual(["task-1", "Concluído"]);
  });
});
