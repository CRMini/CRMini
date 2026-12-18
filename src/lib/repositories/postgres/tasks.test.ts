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

import { createTask, getTask, listTasks, listTaskContextOptions, updateTask, updateTaskStatus } from "./tasks";

const validTask = {
  contact_type: "Tarefa",
  subject: "  Retornar proposta  ",
  description: null,
  scheduled_at: "2026-10-12T09:00:00-03:00",
};

const taskRow = (overrides: Record<string, unknown> = {}) => ({
  id: "task-1",
  contact_type: "Tarefa",
  subject: "Retornar proposta",
  description: null,
  scheduled_at: "2026-10-12T12:00:00.000Z",
  duration_minutes: null,
  status: "Agendada",
  context_type: "company",
  context_id: "company-1",
  related_contact_id: null,
  company_id: "company-1",
  contact_id: null,
  context_name: "Empresa Alfa",
  company_name: "Empresa Alfa",
  contact_name: null,
  ...overrides,
});

function setConnectedClient() {
  poolConnect.mockResolvedValue({ query: clientQuery, release });
}

function rowForContext(
  context: { type: string; id: string },
  overrides: Record<string, unknown> = {},
) {
  return taskRow({
    context_type: context.type,
    context_id: context.id,
    ...overrides,
  });
}

beforeEach(() => {
  poolQuery.mockReset();
  poolConnect.mockReset();
  clientQuery.mockReset();
  release.mockReset();
  setConnectedClient();
});

describe("tasks (PostgreSQL) sem banco real", () => {
  it("consulta somente opções compactas, distintas e filtradas por data", async () => {
    const options = [{ type: "lead", id: "l1", label: "Lead Fictício" }];
    poolQuery.mockResolvedValue({ rows: options });
    await expect(listTaskContextOptions("start", "end")).resolves.toEqual(options);
    const [sql, values] = poolQuery.mock.calls[0];
    expect(sql).toContain("SELECT DISTINCT link.entity_type AS type, link.entity_id AS id");
    expect(sql).toContain("t.scheduled_at >= $1::text AND t.scheduled_at < $2::text");
    expect(sql).toContain("ORDER BY type, label, id");
    expect(sql).not.toContain("t.description");
    expect(values).toEqual(["start", "end"]);
  });
  describe("createTask", () => {
    it.each([
      [
        "company",
        { type: "company", id: "company-1" },
        { rows: [{ id: "company-1" }] },
        "FROM companies",
      ],
      [
        "contact",
        { type: "contact", id: "contact-1" },
        { rows: [{ id: "contact-1", company_id: "company-1" }] },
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
        "FROM opportunities",
      ],
      [
        "lead",
        { type: "lead", id: "lead-1" },
        { rows: [{ id: "lead-1" }] },
        "FROM leads",
      ],
    ])(
      "cria tarefa com contexto %s e relê pela consulta de leitura",
      async (contextType, context, targetResult, targetSql) => {
        poolQuery.mockResolvedValue({ rows: [rowForContext(context)] });
        clientQuery.mockImplementation(async (sql: string) => {
          if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
          if (sql.includes(targetSql)) return targetResult;
          if (sql.includes("INSERT INTO tasks"))
            return { rows: [rowForContext(context)] };
          return { rows: [] };
        });

        const result = await createTask({
          ...validTask,
          context,
        } as Parameters<typeof createTask>[0]);

        expect(result).toMatchObject({
          context,
          subject: "Retornar proposta",
          scheduled_at: "2026-10-12T12:00:00.000Z",
          status: "Agendada",
          display_status: expect.any(String),
        });
        const taskInsert = clientQuery.mock.calls.find(([sql]) =>
          String(sql).includes("INSERT INTO tasks"),
        );
        expect(taskInsert?.[0]).toContain("INSERT INTO tasks");
        expect(taskInsert?.[0]).not.toContain("context_type");
        expect(taskInsert?.[1]).toEqual([
          expect.any(String),
          "Tarefa",
          "Retornar proposta",
          null,
          "2026-10-12T12:00:00.000Z",
          null,
          null,
        ]);
        expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
          "BEGIN",
          expect.stringContaining(targetSql),
          expect.stringContaining("INSERT INTO tasks"),
          expect.stringContaining("INSERT INTO task_entity_links"),
          "COMMIT",
        ]);
        // A resposta vem da releitura pelo SELECT compartilhado com a listagem.
        expect(poolQuery).toHaveBeenCalledTimes(1);
        expect(poolQuery.mock.calls[0][1]).toEqual([
          taskInsert?.[1]?.[0],
        ]);
        expect(release).toHaveBeenCalledOnce();
      },
    );

    it("persiste a duração informada no INSERT", async () => {
      poolQuery.mockResolvedValue({ rows: [taskRow({ duration_minutes: 45 })] });
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("FROM companies")) return { rows: [{ id: "company-1" }] };
        if (sql.includes("INSERT INTO tasks"))
          return { rows: [taskRow({ duration_minutes: 45 })] };
        return { rows: [] };
      });

      const result = await createTask({
        ...validTask,
        duration_minutes: 45,
        responsible: "  Pessoa responsável  ",
        context: { type: "company", id: "company-1" },
      });

      expect(result?.duration_minutes).toBe(45);
      const taskInsert = clientQuery.mock.calls.find(([sql]) =>
        String(sql).includes("INSERT INTO tasks"),
      );
      expect(taskInsert?.[1]).toEqual([
        expect.any(String),
        "Tarefa",
        "Retornar proposta",
        null,
        "2026-10-12T12:00:00.000Z",
        45,
        "Pessoa responsável",
      ]);
    });

    it("preserva o payload legado company_id/contact_id na associação", async () => {
      poolQuery.mockResolvedValue({
        rows: [
          taskRow({
            related_contact_id: "contact-1",
            contact_id: "contact-1",
          }),
        ],
      });
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("FROM companies"))
          return { rows: [{ id: "company-1" }] };
        if (sql.includes("FROM contacts"))
          return { rows: [{ id: "contact-1", company_id: "company-1" }] };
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
        related_contact_id: "contact-1",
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
      poolQuery.mockResolvedValue({ rows: [taskRow()] });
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
      expect(poolQuery).not.toHaveBeenCalled();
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

  describe("getTask", () => {
    it("consulta pelo id e remove os campos internos do contexto", async () => {
      poolQuery.mockResolvedValue({
        rows: [
          taskRow({
            scheduled_at: "2999-01-01T00:00:00.000Z",
            context_name: "Empresa Alfa",
          }),
        ],
      });

      const task = await getTask("task-1");

      expect(poolQuery.mock.calls[0][1]).toEqual(["task-1"]);
      expect(String(poolQuery.mock.calls[0][0])).toContain("WHERE t.id = $1");
      expect(task).toMatchObject({
        id: "task-1",
        context: { type: "company", id: "company-1" },
        context_name: "Empresa Alfa",
        duration_minutes: null,
        display_status: "Agendada",
      });
      expect(task).not.toHaveProperty("context_type");
      expect(task).not.toHaveProperty("context_id");
    });

    it("devolve null quando não há linha", async () => {
      poolQuery.mockResolvedValue({ rows: [] });

      await expect(getTask("missing")).resolves.toBeNull();
    });
  });

  describe("listTasks", () => {
    it("filtra tipo e vínculo no SQL antes do limite, usando parâmetros", async () => {
      poolQuery.mockResolvedValue({ rows: [] });
      await listTasks(null, null, "Atrasada", null, null, null, {
        limit: 26, offset: 25, contextType: "contact", contextId: "contact-1", contactType: "Ligar",
      });
      const [sql, values] = poolQuery.mock.calls[0];
      expect(sql).toContain("link.entity_type = $10::text");
      expect(sql).toContain("link.entity_id = $11::text");
      expect(sql).toContain("t.contact_type = $12::text");
      expect(sql.indexOf("t.contact_type = $12::text")).toBeLessThan(sql.indexOf("LIMIT $8 OFFSET $9"));
      expect(values.slice(7)).toEqual([26, 25, "contact", "contact-1", "Ligar"]);
    });
    it("aplica limite e deslocamento no banco e preserva parâmetros dos filtros", async () => {
      poolQuery.mockResolvedValue({ rows: [] });
      await expect(listTasks("start", "end", "Agendada", null, "company-1", null, { limit: 26, offset: 25 }))
        .resolves.toEqual([]);
      const [sql, values] = poolQuery.mock.calls[0];
      expect(sql).toMatch(/ORDER BY t\.updated_at DESC, t\.id DESC\s+LIMIT \$8 OFFSET \$9/);
      expect(values).toEqual(["start", "end", "Agendada", expect.any(String), null, "company-1", null, 26, 25, null, null, null]);
      await listTasks(null, null, null);
      expect(poolQuery.mock.calls[1][0]).toContain("ORDER BY t.scheduled_at, t.id");
      expect(poolQuery.mock.calls[1][0]).not.toContain("LIMIT $8");
    });
    it("parametriza o vínculo direto à oportunidade sem misturar outros contextos", async () => {
      poolQuery.mockResolvedValue({ rows: [] });
      await listTasks(null, null, null, null, null, "opportunity-1");
      const [sql, values] = poolQuery.mock.calls[0];
      expect(sql).toContain("link.entity_type = 'opportunity' AND link.entity_id = $7");
      expect(sql).toContain("ORDER BY t.updated_at DESC, t.id DESC");
      expect(values[6]).toBe("opportunity-1");
    });

    it("parametriza a empresa e inclui vínculos por contato e oportunidade", async () => {
      poolQuery.mockResolvedValue({ rows: [] });
      await listTasks(null, null, null, null, "company-1");
      const [sql, values] = poolQuery.mock.calls[0];
      expect(sql).toContain("p.company_id = $6");
      expect(sql).toContain("o.company_id = $6");
      expect(sql).toContain("converted_opportunity.company_id = $6");
      expect(sql).toContain("converted_opportunity.id = l.opportunity_id");
      expect(sql).toContain("link.entity_id = $6");
      expect(values[5]).toBe("company-1");
    });

    it("parametriza o vínculo com o Lead e ordena por criação", async () => {
      poolQuery.mockResolvedValue({ rows: [] });
      await listTasks(null, null, null, "lead-1");
      const [sql, values] = poolQuery.mock.calls[0];
      expect(sql).toContain("link.entity_type = 'lead' AND link.entity_id = $5");
      expect(sql).toContain("ORDER BY t.created_at DESC, t.id DESC");
      expect(values[4]).toBe("lead-1");
    });

    it("faz LEFT JOIN estáticos e devolve contextos, rótulos e campos legacy", async () => {
      poolQuery.mockResolvedValue({
        rows: [
          taskRow({
            context_type: "company",
            context_id: "company-1",
            company_id: "company-1",
            contact_id: "contact-1",
            related_contact_id: "contact-1",
            company_name: "Empresa Alfa",
            contact_name: "Pessoa Alfa",
            context_name: "Empresa Alfa",
          }),
          taskRow({
            id: "task-2",
            context_type: "company",
            context_id: "company-2",
            company_id: "company-2",
            contact_id: null,
            company_name: "Empresa sem contato",
            contact_name: null,
            context_name: "Empresa sem contato",
          }),
          taskRow({
            id: "task-3",
            context_type: "contact",
            context_id: "contact-2",
            company_id: "company-3",
            contact_id: "contact-2",
            company_name: "Empresa Beta",
            contact_name: "Pessoa Beta",
            context_name: "Pessoa Beta",
          }),
          taskRow({
            id: "task-4",
            context_type: "opportunity",
            context_id: "opportunity-1",
            company_id: "company-4",
            contact_id: "contact-4",
            company_name: "Empresa Gama",
            contact_name: "Pessoa Gama",
            context_name: "Oportunidade Gama",
          }),
          taskRow({
            id: "task-5",
            context_type: "lead",
            context_id: "lead-1",
            company_id: null,
            contact_id: null,
            company_name: "Lead Delta Ltda.",
            contact_name: "Pessoa Delta",
            context_name: "Lead Delta Ltda.",
          }),
        ],
      });

      const tasks = await listTasks("start", "end", "Agendada");
      const [sql, values] = poolQuery.mock.calls[0];

      expect(sql).toContain("LEFT JOIN task_entity_links");
      expect(sql).toContain("LEFT JOIN task_contact_associations");
      expect(sql).toContain("LEFT JOIN companies");
      expect(sql).toContain("LEFT JOIN contacts");
      expect(sql).toContain("LEFT JOIN opportunities");
      expect(sql).toContain("LEFT JOIN leads");
      expect(values).toHaveLength(7);
      expect(values[6]).toBeNull();
      expect(values[0]).toBe("start");
      expect(values[1]).toBe("end");
      expect(values[2]).toBe("Agendada");
      expect(values[3]).toEqual(expect.any(String));
      expect(tasks.map((task) => task.context)).toEqual([
        { type: "company", id: "company-1" },
        { type: "company", id: "company-2" },
        { type: "contact", id: "contact-2" },
        { type: "opportunity", id: "opportunity-1" },
        { type: "lead", id: "lead-1" },
      ]);
      expect(tasks.map((task) => task.context_name)).toEqual([
        "Empresa Alfa",
        "Empresa sem contato",
        "Pessoa Beta",
        "Oportunidade Gama",
        "Lead Delta Ltda.",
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
      expect(tasks[0].display_status).toBe("Atrasada");
    });

    it("trata Atrasada como estado derivado na consulta", async () => {
      poolQuery.mockResolvedValue({ rows: [] });

      await listTasks(null, null, "Atrasada");
      const [sql, values] = poolQuery.mock.calls[0];

      expect(String(sql)).toContain("'Atrasada'");
      expect(String(sql)).toContain("t.status = 'Agendada'");
      expect(values[2]).toBe("Atrasada");
      expect(values[3]).toEqual(expect.any(String));
    });
  });

  describe("updateTask", () => {
    it("substitui os campos editáveis e relê a tarefa após o commit", async () => {
      poolQuery.mockResolvedValue({
        rows: [
          taskRow({
            contact_type: "WhatsApp",
            subject: "Retornar proposta agora",
            duration_minutes: 30,
          }),
        ],
      });
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("UPDATE tasks")) return { rows: [{ id: "task-1" }] };
        return { rows: [] };
      });

      const updated = await updateTask("task-1", {
        contact_type: "WhatsApp",
        subject: "  Retornar proposta agora  ",
        scheduled_at: "2026-10-13T10:00:00-03:00",
        duration_minutes: 30,
      });

      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("UPDATE tasks"),
        "COMMIT",
      ]);
      const update = clientQuery.mock.calls[1];
      expect(update[1]).toEqual([
        "task-1",
        "WhatsApp",
        "Retornar proposta agora",
        null,
        30,
        "2026-10-13T13:00:00.000Z",
        null,
      ]);
      // A releitura acontece depois do COMMIT, em outra conexão do pool.
      expect(poolQuery.mock.calls[0][1]).toEqual(["task-1"]);
      expect(clientQuery.mock.calls.map(([sql]) => sql).at(-1)).toBe("COMMIT");
      expect(updated).toMatchObject({
        id: "task-1",
        contact_type: "WhatsApp",
        subject: "Retornar proposta agora",
        duration_minutes: 30,
        context: { type: "company", id: "company-1" },
        display_status: expect.any(String),
      });
      expect(updated).not.toHaveProperty("context_type");
      expect(release).toHaveBeenCalledOnce();
    });

    it("limpa descrição e duração quando omitidas", async () => {
      poolQuery.mockResolvedValue({ rows: [taskRow()] });
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("UPDATE tasks")) return { rows: [{ id: "task-1" }] };
        return { rows: [] };
      });

      const updated = await updateTask("task-1", {
        contact_type: "Tarefa",
        subject: "Retornar proposta",
        scheduled_at: "2026-10-12T09:00:00-03:00",
      });

      const update = clientQuery.mock.calls[1];
      expect(update[1]).toEqual([
        "task-1",
        "Tarefa",
        "Retornar proposta",
        null,
        null,
        "2026-10-12T12:00:00.000Z",
        null,
      ]);
      expect(updated?.description).toBeNull();
      expect(updated?.duration_minutes).toBeNull();
    });

    it("faz rollback e devolve null quando a tarefa não existe", async () => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("UPDATE tasks")) return { rows: [] };
        return { rows: [] };
      });

      await expect(
        updateTask("missing", {
          contact_type: "Tarefa",
          subject: "Sem tarefa",
          scheduled_at: "2026-10-12T09:00:00-03:00",
        }),
      ).resolves.toBeNull();

      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("UPDATE tasks"),
        "ROLLBACK",
      ]);
      expect(poolQuery).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
    });
  });

  describe("updateTaskStatus", () => {
    it("altera o status após o commit e devolve a tarefa completa", async () => {
      poolQuery.mockResolvedValue({
        rows: [taskRow({ status: "Concluída" })],
      });
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.includes("UPDATE tasks")) return { rows: [{ id: "task-1" }] };
        return { rows: [] };
      });

      const updated = await updateTaskStatus("task-1", "Concluída");

      expect(clientQuery.mock.calls[1][1]).toEqual(["task-1", "Concluída"]);
      expect(clientQuery.mock.calls[1][0]).toContain("WHEN status = $2 THEN status_changed_at");
      expect(clientQuery.mock.calls[1][0]).toContain("status_changed_at = CASE");
      expect(poolQuery.mock.calls[0][0]).toContain("t.status_changed_at");
      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("UPDATE tasks"),
        "COMMIT",
      ]);
      expect(poolQuery.mock.calls[0][1]).toEqual(["task-1"]);
      expect(updated).toMatchObject({
        id: "task-1",
        status: "Concluída",
        display_status: "Concluída",
      });
      expect(release).toHaveBeenCalledOnce();
    });

    it("devolve null e faz rollback quando a tarefa não existe", async () => {
      clientQuery.mockImplementation(async (sql: string) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("UPDATE tasks")) return { rows: [] };
        return { rows: [] };
      });

      await expect(
        updateTaskStatus("missing", "Cancelada"),
      ).resolves.toBeNull();

      expect(clientQuery.mock.calls.map(([sql]) => sql)).toEqual([
        "BEGIN",
        expect.stringContaining("UPDATE tasks"),
        "ROLLBACK",
      ]);
      expect(poolQuery).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
    });
  });
});
