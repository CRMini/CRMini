import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getTask, updateTask, updateTaskStatus } = vi.hoisted(() => ({
  getTask: vi.fn(),
  updateTask: vi.fn(),
  updateTaskStatus: vi.fn(),
}));

vi.mock("@/lib/repositories/tasks", () => ({
  getTask,
  updateTask,
  updateTaskStatus,
}));

import { GET, PATCH, PUT } from "./route";

const params = { params: Promise.resolve({ id: "task-1" }) };

function jsonRequest(method: string, body: unknown) {
  return new NextRequest("http://localhost/api/tasks/task-1", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function rawRequest(method: string, body: string) {
  return new NextRequest("http://localhost/api/tasks/task-1", {
    method,
    headers: { "Content-Type": "application/json" },
    body,
  });
}

const existingTask = () => ({
  id: "task-1",
  contact_type: "Tarefa",
  subject: "Retornar proposta",
  scheduled_at: "2026-10-12T12:00:00.000Z",
  status: "Agendada",
  display_status: "Agendada",
  context: { type: "company", id: "company-1" },
});

const editableBody = () => ({
  contact_type: "WhatsApp",
  subject: "Retornar proposta",
  scheduled_at: "2026-10-12T09:00:00-03:00",
});

it.each(["PUT", "PATCH"])("retorna 409 para alteração %s de tarefa finalizada", async (method) => {
  getTask.mockResolvedValue({ ...existingTask(), status: "Cancelada" });
  updateTask.mockResolvedValue(null);
  updateTaskStatus.mockResolvedValue(null);
  const response = method === "PUT"
    ? await PUT(jsonRequest(method, editableBody()), params)
    : await PATCH(jsonRequest(method, { status: "Concluída" }), params);
  expect(response.status).toBe(409);
  await expect(response.json()).resolves.toEqual({ error: "Tarefa encerrada ou cancelada não pode ser alterada." });
});

beforeEach(() => {
  getTask.mockReset();
  updateTask.mockReset();
  updateTaskStatus.mockReset();
});

describe("GET /api/tasks/[id]", () => {
  it("retorna a tarefa encontrada", async () => {
    getTask.mockResolvedValue(existingTask());

    const response = await GET(new NextRequest("http://localhost/api/tasks/task-1"), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(existingTask());
    expect(getTask).toHaveBeenCalledWith("task-1");
  });

  it("retorna 404 quando a tarefa não existe", async () => {
    getTask.mockResolvedValue(null);

    const response = await GET(new NextRequest("http://localhost/api/tasks/task-1"), params);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Tarefa não encontrada.",
    });
  });

  it("retorna 400 quando o repositório lança exceção", async () => {
    getTask.mockRejectedValue(new Error("database is locked"));

    const response = await GET(new NextRequest("http://localhost/api/tasks/task-1"), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível carregar a tarefa.",
    });
  });
});

describe("PUT /api/tasks/[id]", () => {
  it("substitui os campos editáveis e retorna a tarefa atualizada", async () => {
    const updated = { ...existingTask(), subject: "Retornar proposta agora" };
    updateTask.mockResolvedValue(updated);
    const body = { ...editableBody(), duration_minutes: 30 };

    const response = await PUT(jsonRequest("PUT", body), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(updated);
    expect(updateTask).toHaveBeenCalledWith("task-1", body);
  });

  it("aceita payload sem descrição e sem duração", async () => {
    updateTask.mockResolvedValue(existingTask());

    const response = await PUT(jsonRequest("PUT", editableBody()), params);

    expect(response.status).toBe(200);
    expect(updateTask).toHaveBeenCalledWith("task-1", editableBody());
  });

  it("retorna 400 para corpo JSON malformado", async () => {
    const response = await PUT(rawRequest("PUT", "não é json"), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(updateTask).not.toHaveBeenCalled();
  });

  it.each([
    ["tipo legado", { contact_type: "email" }, "Tipo de contato inválido."],
    [
      "assunto vazio",
      { subject: "   " },
      "Informe um assunto (até 200 caracteres).",
    ],
    [
      "data inválida",
      { scheduled_at: "não é data" },
      "Informe uma data e hora válidas.",
    ],
    ["duração inválida", { duration_minutes: -1 }, "Duração inválida."],
    ["responsável inválido", { responsible: 123 }, "Informe um responsável com até 200 caracteres."],
  ])("retorna 400 para %s sem chamar o repositório", async (_label, change, message) => {
    const response = await PUT(
      jsonRequest("PUT", { ...editableBody(), ...change }),
      params,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: message });
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("retorna 404 quando a tarefa não existe", async () => {
    updateTask.mockResolvedValue(null);

    const response = await PUT(jsonRequest("PUT", editableBody()), params);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Tarefa não encontrada.",
    });
  });

  it("retorna 400 quando o repositório lança exceção", async () => {
    updateTask.mockRejectedValue(new Error("database is locked"));

    const response = await PUT(jsonRequest("PUT", editableBody()), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível atualizar a tarefa.",
    });
  });
});

describe("PATCH /api/tasks/[id]", () => {
  it("retorna 400 para corpo JSON malformado", async () => {
    const response = await PATCH(rawRequest("PATCH", "não é json"), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(updateTaskStatus).not.toHaveBeenCalled();
  });

  it.each(["Inválido", "Aberto", "Concluído", "Agendada"])(
    "retorna 400 para o status %s sem chamar o repositório",
    async (status) => {
      const response = await PATCH(jsonRequest("PATCH", { status }), params);

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "Status inválido.",
      });
      expect(updateTaskStatus).not.toHaveBeenCalled();
    },
  );

  it.each(["Concluída", "Cancelada"])(
    "altera a tarefa para %s e retorna a tarefa",
    async (status) => {
      const updated = { ...existingTask(), status };
      updateTaskStatus.mockResolvedValue(updated);

      const response = await PATCH(jsonRequest("PATCH", { status }), params);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual(updated);
      expect(updateTaskStatus).toHaveBeenCalledWith("task-1", status);
    },
  );

  it("retorna 404 quando a tarefa não existe", async () => {
    updateTaskStatus.mockResolvedValue(null);

    const response = await PATCH(jsonRequest("PATCH", { status: "Concluída" }), params);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Tarefa não encontrada.",
    });
  });

  it("retorna 400 quando o repositório lança exceção", async () => {
    updateTaskStatus.mockRejectedValue(new Error("database is locked"));

    const response = await PATCH(jsonRequest("PATCH", { status: "Cancelada" }), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível atualizar a tarefa.",
    });
  });
});
