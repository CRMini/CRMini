import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { updateCompany, getCompany, deactivateCompany } = vi.hoisted(() => ({
  updateCompany: vi.fn(),
  getCompany: vi.fn(),
  deactivateCompany: vi.fn(),
}));

vi.mock("@/lib/repositories/companies", () => ({
  updateCompany,
  getCompany,
  deactivateCompany,
}));

import { DELETE, GET, PUT } from "./route";

function putRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/companies/client-1", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function getRequest() {
  return new NextRequest("http://localhost/api/companies/client-1");
}

function deleteRequest() {
  return new NextRequest("http://localhost/api/companies/client-1", {
    method: "DELETE",
  });
}

const params = { params: Promise.resolve({ id: "client-1" }) };

describe("GET /api/companies/[id]", () => {
  beforeEach(() => {
    getCompany.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("retorna o cliente encontrado", async () => {
    getCompany.mockResolvedValue({
      found: true,
      company: { id: "client-1", company_name: "Empresa" },
    });

    const response = await GET(getRequest(), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      id: "client-1",
      company_name: "Empresa",
    });
    expect(getCompany).toHaveBeenCalledWith("client-1");
  });

  it("retorna 404 quando o cliente não existe", async () => {
    getCompany.mockResolvedValue({ found: false, company: undefined });

    const response = await GET(getRequest(), params);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Empresa não encontrada.",
    });
  });

  it("retorna 503 quando o repositório falha", async () => {
    getCompany.mockRejectedValue(new Error("database is locked"));

    const response = await GET(getRequest(), params);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Erro ao consultar empresa.",
    });
  });
});

describe("PUT /api/companies/[id]", () => {
  beforeEach(() => {
    updateCompany.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    ["ausente", {}],
    ["em branco", { company_name: "   " }],
    ["só espaços", { company_name: " \t " }],
  ])("retorna 400 quando o nome da empresa está %s", async (_label, body) => {
    const response = await PUT(putRequest(body), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe o nome da empresa.",
    });
    expect(updateCompany).not.toHaveBeenCalled();
  });

  it("retorna 400 quando o corpo não é JSON", async () => {
    const response = await PUT(
      new NextRequest("http://localhost/api/companies/client-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "não é json",
      }),
      params,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(updateCompany).not.toHaveBeenCalled();
  });

  it("retorna 400 quando o corpo é um array", async () => {
    const response = await PUT(
      new NextRequest("http://localhost/api/companies/client-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "[]",
      }),
      params,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(updateCompany).not.toHaveBeenCalled();
  });

  it("retorna 404 quando o cliente não existe", async () => {
    updateCompany.mockResolvedValue(null);

    const response = await PUT(
      putRequest({ company_name: "Empresa", contacts: [] }),
      params,
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Empresa não encontrada.",
    });
  });

  it("aceita a remoção de contatos sem bloquear por vínculos", async () => {
    updateCompany.mockResolvedValue({
      id: "client-1",
      company_name: "Empresa",
      contacts: [],
    });

    const response = await PUT(
      putRequest({ company_name: "Empresa", contacts: [] }),
      params,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      id: "client-1",
      company_name: "Empresa",
      contacts: [],
    });
    expect(updateCompany).toHaveBeenCalledWith("client-1", {
      company_name: "Empresa",
      contacts: [],
    });
  });

  it("rejeita campos de cliente legados e canônicos conflitantes nos contatos", async () => {
    const response = await PUT(
      putRequest({
        company_name: "Empresa",
        contacts: [
          {
            full_name: "Nome",
            client_id: "client-1",
            company_id: "company-2",
          },
        ],
      }),
      params,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Dados inválidos." });
    expect(updateCompany).not.toHaveBeenCalled();
  });

  it("mantém os vínculos canônicos dos contatos ao atualizar", async () => {
    updateCompany.mockResolvedValue({
      id: "client-1",
      company_name: "Empresa",
    });

    const response = await PUT(
      putRequest({
        company_name: "Empresa",
        contacts: [{ full_name: "Nome", company_id: "client-1" }],
      }),
      params,
    );

    expect(response.status).toBe(200);
    expect(updateCompany).toHaveBeenCalledWith("client-1", {
      company_name: "Empresa",
      contacts: [{ full_name: "Nome", company_id: "client-1" }],
    });
  });

  it("mantém o contrato de sucesso", async () => {
    updateCompany.mockResolvedValue({ id: "client-1", company_name: "Empresa" });

    const response = await PUT(
      putRequest({ company_name: "Empresa", contacts: [] }),
      params,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      id: "client-1",
      company_name: "Empresa",
    });
  });

  it("retorna 500 sem vazar detalhes quando o repositório falha", async () => {
    updateCompany.mockRejectedValue(new Error("database is locked"));

    const response = await PUT(
      putRequest({ company_name: "Empresa", contacts: [] }),
      params,
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível atualizar a empresa.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});

describe("DELETE /api/companies/[id]", () => {
  beforeEach(() => {
    deactivateCompany.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("desativa o cliente e retorna 204 sem corpo", async () => {
    deactivateCompany.mockResolvedValue({ found: true, row: { id: "client-1" } });

    const response = await DELETE(deleteRequest(), params);

    expect(response.status).toBe(204);
    expect(deactivateCompany).toHaveBeenCalledWith("client-1");
    expect(await response.text()).toBe("");
  });

  it("retorna 404 quando o cliente não existe", async () => {
    deactivateCompany.mockResolvedValue({ found: false, row: undefined });

    const response = await DELETE(deleteRequest(), params);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Empresa não encontrada.",
    });
  });

  it("retorna 500 quando o repositório falha", async () => {
    deactivateCompany.mockRejectedValue(new Error("database is locked"));

    const response = await DELETE(deleteRequest(), params);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível remover ou desativar a empresa.",
    });
  });
});
