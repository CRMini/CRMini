import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listTasks, createTask } = vi.hoisted(() => ({
  listTasks: vi.fn(),
  createTask: vi.fn(),
}));

vi.mock("@/lib/repositories/tasks", () => ({ listTasks, createTask }));

import { GET, POST } from "./route";

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function rawPostRequest(body: string) {
  return new NextRequest("http://localhost/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

const validTask = () => ({
  contact_type: "Tarefa",
  subject: "Retornar proposta",
  scheduled_at: "2026-10-12T09:00:00-03:00",
  company_id: "client-1",
  contact_id: "contact-1",
});

const validTaskFields = () => ({
  contact_type: "Tarefa",
  subject: "Retornar proposta",
  scheduled_at: "2026-10-12T09:00:00-03:00",
});

describe("GET /api/tasks", () => {
  beforeEach(() => {
    listTasks.mockReset();
    listTasks.mockResolvedValue([]);
  });

  it("pagina com filtros e retorna itens sem alterar o array legado", async () => {
    const rows = Array.from({ length: 26 }, (_, index) => ({ id: `task-${index}`, company_id: "company-1" }));
    listTasks.mockResolvedValueOnce(rows).mockResolvedValueOnce(rows.slice(0, 1));
    const response = await GET(new NextRequest(
      "http://localhost/api/tasks?paginated=1&page=2&pageSize=25&date=2026-10-14&status=Atrasada&company_id=company-1",
    ));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      items: rows.slice(0, 25), page: 2, pageSize: 25, hasMore: true,
    });
    expect(listTasks).toHaveBeenCalledWith(
      "2026-10-14T03:00:00.000Z", "2026-10-15T03:00:00.000Z",
      "Atrasada", null, "company-1", null, expect.objectContaining({ limit: 26, offset: 25 }),
    );
    const last = await GET(new NextRequest("http://localhost/api/tasks?paginated=true&lead_id=lead-1"));
    await expect(last.json()).resolves.toEqual({
      items: rows.slice(0, 1), page: 1, pageSize: 25, hasMore: false,
    });
    expect(listTasks).toHaveBeenLastCalledWith(null, null, null, "lead-1", null, null, expect.objectContaining({ limit: 26, offset: 0 }));
  });

  it.each([25, 50, 100])("aceita tamanho %i e lista vazia", async (size) => {
    const response = await GET(new NextRequest(
      `http://localhost/api/tasks?paginated=1&page=2&pageSize=${size}&opportunity_id=o1`,
    ));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ items: [], page: 2, pageSize: size, hasMore: false });
    expect(listTasks).toHaveBeenCalledWith(null, null, null, null, null, "o1", expect.objectContaining({ limit: size + 1, offset: size }));
  });

  it("aceita o maior deslocamento válido e recusa o próximo sem consultar repositório", async () => {
    const maxPage = Math.floor(2_147_483_647 / 100) + 1;
    const valid = await GET(new NextRequest(
      `http://localhost/api/tasks?paginated=1&page=${maxPage}&pageSize=100`,
    ));
    expect(valid.status).toBe(200);
    expect(listTasks).toHaveBeenCalledWith(null, null, null, null, null, null, expect.objectContaining({
      limit: 101, offset: (maxPage - 1) * 100,
    }));
    listTasks.mockClear();
    const invalid = await GET(new NextRequest(
      `http://localhost/api/tasks?paginated=1&page=${maxPage + 1}&pageSize=100`,
    ));
    expect(invalid.status).toBe(400);
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("mantém array legado mesmo que page seja fornecida sem opt-in", async () => {
    listTasks.mockResolvedValueOnce([{ id: "task-1" }]);
    const response = await GET(new NextRequest("http://localhost/api/tasks?page=2"));
    await expect(response.json()).resolves.toEqual([{ id: "task-1" }]);
    expect(listTasks).toHaveBeenCalledWith(null, null, null, null);
  });

  it("aplica tipo e registro vinculados e tipo de atividade antes da página", async () => {
    const response = await GET(new NextRequest(
      "http://localhost/api/tasks?paginated=1&context_type=contact&context_id=contact-1&contact_type=telefone&status=Agendada",
    ));
    expect(response.status).toBe(200);
    expect(listTasks).toHaveBeenCalledWith(null, null, "Agendada", null, null, null, {
      limit: 26, offset: 0, contextType: "contact", contextId: "contact-1", contactType: "telefone",
    });
  });

  it.each([
    "context_type=missing", "context_type=contact&context_type=lead",
    "context_id=contact-1", "context_type=company&context_id=+",
    "context_type=lead&context_id=a&context_id=b",
    "contact_type=invalid", "contact_type=Tarefa&contact_type=Ligar",
    "context_type=company&company_id=company-1",
  ])("rejeita filtro paginado inválido %s", async (query) => {
    const response = await GET(new NextRequest(`http://localhost/api/tasks?paginated=1&${query}`));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Filtro de tarefa inválido." });
    expect(listTasks).not.toHaveBeenCalled();
  });

  it.each(["paginated=0", "paginated=", "paginated=1&page=0", "paginated=1&page=01", "paginated=1&page=-1", "paginated=1&page=1.5", "paginated=1&page=9007199254740992", "paginated=1&pageSize=26", "paginated=1&pageSize=01", "paginated=1&pageSize=0"])(
    "recusa paginação inválida: %s",
    async (params) => {
      const response = await GET(new NextRequest(`http://localhost/api/tasks?${params}`));
      expect(response.status).toBe(400);
      expect((await response.json()).error).toMatch(/inválid/);
      expect(listTasks).not.toHaveBeenCalled();
    },
  );

  it("requests tasks without a date range when date is omitted", async () => {
    listTasks.mockResolvedValue([
      { id: "task-1", company_id: "client-1", subject: "Retornar proposta" },
    ]);
    const response = await GET(new NextRequest("http://localhost/api/tasks"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: "task-1", company_id: "client-1", subject: "Retornar proposta" },
    ]);
    expect(listTasks).toHaveBeenCalledWith(null, null, null, null);
  });

  it("restringe a listagem ao lead solicitado", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/tasks?lead_id=l1"),
    );
    expect(response.status).toBe(200);
    expect(listTasks).toHaveBeenCalledWith(null, null, null, "l1");
  });

  it("restringe a listagem à empresa solicitada", async () => {
    const response = await GET(new NextRequest("http://localhost/api/tasks?company_id=c1"));
    expect(response.status).toBe(200);
    expect(listTasks).toHaveBeenCalledWith(null, null, null, null, "c1");
  });

  it("restringe a listagem ao contexto da oportunidade", async () => {
    const response = await GET(new NextRequest("http://localhost/api/tasks?opportunity_id=o1"));
    expect(response.status).toBe(200);
    expect(listTasks).toHaveBeenCalledWith(null, null, null, null, null, "o1");
  });

  it.each([
    "opportunity_id=+",
    "opportunity_id=a&opportunity_id=b",
    "opportunity_id=a&company_id=b",
    "opportunity_id=a&lead_id=b",
  ])("rejeita contexto de oportunidade inválido %s", async (params) => {
    const response = await GET(new NextRequest(`http://localhost/api/tasks?${params}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Contexto inválido." });
    expect(listTasks).not.toHaveBeenCalled();
  });

  it.each(["company_id=+", "company_id=a&company_id=b", "company_id=a&lead_id=b"])(
    "rejeita o contexto inválido %s", async (params) => {
      const response = await GET(new NextRequest(`http://localhost/api/tasks?${params}`));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Contexto inválido." });
      expect(listTasks).not.toHaveBeenCalled();
    },
  );

  it.each(["lead_id=+", "lead_id=a&lead_id=b"])(
    "rejeita %s",
    async (params) => {
      const response = await GET(
        new NextRequest(`http://localhost/api/tasks?${params}`),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Lead inválido." });
      expect(listTasks).not.toHaveBeenCalled();
    },
  );

  it.each(["Agendada", "Concluída", "Cancelada", "Atrasada"])(
    "aceita o filtro de status %s",
    async (status) => {
      const response = await GET(
        new NextRequest(`http://localhost/api/tasks?status=${status}`),
      );
      expect(response.status).toBe(200);
      expect(listTasks).toHaveBeenCalledWith(null, null, status, null);
    },
  );

  it("aplica o filtro de status junto do dia civil", async () => {
    const response = await GET(
      new NextRequest(
        "http://localhost/api/tasks?date=2026-10-14&status=Atrasada",
      ),
    );
    expect(response.status).toBe(200);
    expect(listTasks).toHaveBeenCalledWith(
      "2026-10-14T03:00:00.000Z",
      "2026-10-15T03:00:00.000Z",
      "Atrasada",
      null,
    );
  });

  it("rejeita um status não suportado", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/tasks?status=Inválido"),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Status inválido.",
    });
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("retorna 400 quando o repositório lança exceção", async () => {
    listTasks.mockRejectedValue(new Error("database is locked"));

    const response = await GET(new NextRequest("http://localhost/api/tasks"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível carregar as tarefas.",
    });
  });
});

describe("POST /api/tasks", () => {
  beforeEach(() => {
    createTask.mockReset();
  });

  it("retorna 400 para corpo JSON malformado", async () => {
    const response = await POST(rawPostRequest("não é json"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("retorna 400 para corpo array", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "[]",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Dados inválidos.",
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it.each([
    [
      "assunto vazio",
      { ...validTask(), subject: "   " },
      "Informe um assunto (até 200 caracteres).",
    ],
    [
      "tipo inválido",
      { ...validTask(), contact_type: "sms" },
      "Tipo de contato inválido.",
    ],
    [
      "cliente ausente",
      { ...validTask(), company_id: undefined },
      "Informe empresa e contato.",
    ],
    [
      "data/hora inválida",
      { ...validTask(), scheduled_at: "não é data" },
      "Informe uma data e hora válidas.",
    ],
    [
      "duração inválida",
      { ...validTask(), duration_minutes: 0 },
      "Duração inválida.",
    ],
  ])("retorna 400 para %s", async (_label, body, message) => {
    const response = await POST(postRequest(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: message });
    expect(createTask).not.toHaveBeenCalled();
  });

  it.each(["email", "telefone", "compromisso"])(
    "rejeita o tipo legado %s em cadastro novo",
    async (contact_type) => {
      const response = await POST(
        postRequest({ ...validTask(), contact_type }),
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "Tipo de contato inválido.",
      });
      expect(createTask).not.toHaveBeenCalled();
    },
  );

  it("envia o tipo novo e a duração ao repositório", async () => {
    const payload = { ...validTask(), duration_minutes: 45 };
    createTask.mockResolvedValue({ id: "task-1", ...payload });

    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    expect(createTask).toHaveBeenCalledWith(payload);
  });

  it.each([
    {
      label: "empresa",
      context: { type: "company", id: "company-1" },
      related_contact_id: "contact-1",
    },
    { label: "contato", context: { type: "contact", id: "contact-1" } },
    {
      label: "oportunidade",
      context: { type: "opportunity", id: "opportunity-1" },
    },
    { label: "lead", context: { type: "lead", id: "lead-1" } },
  ])("aceita contexto de $label", async ({ context, related_contact_id }) => {
    const payload = {
      ...validTaskFields(),
      context,
      ...(related_contact_id ? { related_contact_id } : {}),
    };
    createTask.mockResolvedValue({
      id: "task-1",
      ...payload,
      company_name: context.type === "company" ? "Empresa exemplo" : null,
      contact_name: related_contact_id ? "Contato exemplo" : null,
      ...(context.type === "company"
        ? { company_id: context.id, contact_id: related_contact_id }
        : {}),
    });

    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      id: "task-1",
      context,
      ...(context.type === "company"
        ? {
            company_name: "Empresa exemplo",
            contact_name: "Contato exemplo",
            company_id: context.id,
            contact_id: related_contact_id,
          }
        : {}),
    });
    expect(createTask).toHaveBeenCalledWith(payload);
  });

  it("aceita contexto explícito de empresa sem contato relacionado", async () => {
    const payload = {
      ...validTaskFields(),
      context: { type: "company", id: "company-1" },
    };
    createTask.mockResolvedValue({
      id: "task-1",
      ...payload,
      company_id: "company-1",
      contact_id: null,
      company_name: "Empresa exemplo",
      contact_name: null,
    });

    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      id: "task-1",
      context: payload.context,
      company_id: "company-1",
      contact_id: null,
      company_name: "Empresa exemplo",
      contact_name: null,
    });
    expect(createTask).toHaveBeenCalledWith(payload);
  });

  it("mantém compatibilidade com empresa e contato legados", async () => {
    createTask.mockResolvedValue({
      id: "task-1",
      company_id: "client-1",
      contact_id: "contact-1",
      subject: "Retornar proposta",
    });

    const payload = validTask();
    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      id: "task-1",
      company_id: "client-1",
      contact_id: "contact-1",
    });
    expect(createTask).toHaveBeenCalledWith(payload);
  });

  it("mantém compatibilidade com empresa legada sem contato", async () => {
    const payload = { ...validTask(), contact_id: undefined };
    createTask.mockResolvedValue({
      id: "task-1",
      company_id: "client-1",
      contact_id: null,
      subject: "Retornar proposta",
    });

    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    expect(createTask).toHaveBeenCalledWith(payload);
  });

  it.each([
    [
      "contexto desconhecido",
      { ...validTaskFields(), context: { type: "other", id: "x" } },
    ],
    [
      "contexto incompleto",
      { ...validTaskFields(), context: { type: "lead" } },
    ],
    [
      "contato relacionado em contexto que não é empresa",
      {
        ...validTaskFields(),
        context: { type: "contact", id: "contact-1" },
        related_contact_id: "contact-2",
      },
    ],
    [
      "contexto misturado a empresa/contato legados",
      {
        ...validTaskFields(),
        context: { type: "lead", id: "lead-1" },
        company_id: "company-1",
        contact_id: "contact-1",
      },
    ],
  ])("retorna 400 para %s", async (_label, payload) => {
    const response = await POST(postRequest(payload));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toHaveProperty("error");
    expect(createTask).not.toHaveBeenCalled();
  });

  it("retorna 400 quando o contexto não existe ou não é válido", async () => {
    createTask.mockResolvedValue(null);

    const response = await POST(
      postRequest({
        ...validTaskFields(),
        context: { type: "opportunity", id: "missing-opportunity" },
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Contexto inválido ou inexistente.",
    });
  });

  it("rejeita campos de cliente legados e canônicos conflitantes", async () => {
    const response = await POST(
      postRequest({
        ...validTask(),
        client_id: "client-1",
        company_id: "company-2",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe um contexto válido.",
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("retorna 400 quando o repositório lança exceção", async () => {
    createTask.mockRejectedValue(new Error("database is locked"));

    const response = await POST(postRequest(validTask()));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível cadastrar a tarefa.",
    });
  });
});
