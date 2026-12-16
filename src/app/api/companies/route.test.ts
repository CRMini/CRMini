import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listCompanies, listCompanySummaries, listCompanyContactOptions, createCompany, listCompanyOptions } = vi.hoisted(() => ({
  listCompanies: vi.fn(),
  listCompanySummaries: vi.fn(),
  listCompanyContactOptions: vi.fn(),
  createCompany: vi.fn(),
  listCompanyOptions: vi.fn(),
}));

vi.mock("@/lib/repositories/companies", () => ({
  listCompanies,
  listCompanySummaries,
  listCompanyContactOptions,
  createCompany,
  listCompanyOptions,
}));

import { GET, POST } from "./route";

function getRequest(query = "") {
  return new NextRequest(`http://localhost/api/companies${query}`);
}

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/companies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function rawPostRequest(body: string) {
  return new NextRequest("http://localhost/api/companies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

describe("GET /api/companies", () => {
  beforeEach(() => {
    listCompanies.mockReset();
    listCompanySummaries.mockReset();
    listCompanyContactOptions.mockReset();
    listCompanyOptions.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    ["true", true],
    ["false", false],
    ["all", null],
  ])("filtra empresas por situação %s", async (value, active) => {
    listCompanies.mockResolvedValue([]);
    const response = await GET(getRequest(`?active=${value}`));
    expect(response.status).toBe(200);
    expect(listCompanies).toHaveBeenCalledWith(null, active);
  });

  it("rejeita filtros de atividade inválidos sem consultar o banco", async () => {
    const response = await GET(getRequest("?active=1"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Filtro de atividade inválido.",
    });
    expect(listCompanies).not.toHaveBeenCalled();
    expect(listCompanySummaries).not.toHaveBeenCalled();
  });

  it("retorna projeção da listagem sem carregar a resposta completa", async () => {
    const summary = { id: "c1", company_name: "Exemplo", contact_name: "Pessoa", contact_email: null };
    listCompanySummaries.mockResolvedValue([summary]);
    const response = await GET(getRequest("?view=list&q=%20Pessoa%20&active=false"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([summary]);
    expect(listCompanySummaries).toHaveBeenCalledWith("Pessoa", false);
    expect(listCompanies).not.toHaveBeenCalled();
  });

  it("responde 503 quando a projeção falha", async () => {
    listCompanySummaries.mockRejectedValue(new Error("falha de conexão"));
    const response = await GET(getRequest("?view=list"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Não foi possível carregar as empresas." });
  });

  it("retorna referências mínimas incluindo empresas inativas, sem consultar a listagem completa", async () => {
    const options = [{ id: "c1", company_name: "Empresa", is_active: false, contacts: [{ id: "p1", full_name: "Pessoa" }] }];
    listCompanyContactOptions.mockResolvedValue(options);
    const response = await GET(getRequest("?view=references&active=all&q=ignorado"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(options);
    expect(listCompanyContactOptions).toHaveBeenCalledOnce();
    expect(listCompanies).not.toHaveBeenCalled();
  });

  it("pagina apenas no modo opt-in e pede uma linha extra para calcular hasMore", async () => {
    const rows = Array.from({ length: 26 }, (_, index) => ({ id: `c${index}`, company_name: `Empresa ${index}` }));
    listCompanySummaries.mockResolvedValue(rows);
    const response = await GET(getRequest("?view=list&paginated=1&active=true&q=%20alfa%20"));
    expect(response.status).toBe(200);
    expect(listCompanySummaries).toHaveBeenCalledWith("alfa", true, { limit: 26, offset: 0 });
    await expect(response.json()).resolves.toEqual({
      items: rows.slice(0, 25), page: 1, pageSize: 25, hasMore: true,
    });
    listCompanySummaries.mockResolvedValueOnce([]);
    const last = await GET(getRequest("?view=list&paginated=true&page=2&pageSize=50"));
    expect(listCompanySummaries).toHaveBeenLastCalledWith(null, null, { limit: 51, offset: 50 });
    await expect(last.json()).resolves.toEqual({ items: [], page: 2, pageSize: 50, hasMore: false });
  });

  it("aceita o máximo de 100 registros e encerra quando retorna exatamente esse limite", async () => {
    const rows = Array.from({ length: 100 }, (_, index) => ({ id: `c${index}` }));
    listCompanySummaries.mockResolvedValue(rows);
    const response = await GET(getRequest("?view=list&paginated=1&pageSize=100"));
    expect(response.status).toBe(200);
    expect(listCompanySummaries).toHaveBeenCalledWith(null, null, { limit: 101, offset: 0 });
    await expect(response.json()).resolves.toEqual({
      items: rows, page: 1, pageSize: 100, hasMore: false,
    });
  });

  it.each([
    "?view=list&paginated=0",
    "?view=list&paginated=1&page=0",
    "?view=list&paginated=1&page=-1",
    "?view=list&paginated=1&page=1.5",
    "?view=list&paginated=1&page=NaN",
    "?view=list&paginated=1&page=99999999999999999999",
    "?view=list&paginated=1&pageSize=10",
    "?view=list&paginated=1&pageSize=101",
    "?view=list&paginated=1&pageSize=0",
    "?view=list&paginated=1&pageSize=50%20",
  ])("rejeita paginação inválida sem consultar banco: %s", async (query) => {
    const response = await GET(getRequest(query));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: query.includes("paginated=0") ? "Paginação inválida." : "Página ou tamanho de página inválido.",
    });
    expect(listCompanySummaries).not.toHaveBeenCalled();
  });

  it("preserva array legado mesmo se page for informado fora do opt-in", async () => {
    listCompanySummaries.mockResolvedValue([{ id: "c1" }]);
    const response = await GET(getRequest("?view=list&page=2"));
    await expect(response.json()).resolves.toEqual([{ id: "c1" }]);
    expect(listCompanySummaries).toHaveBeenCalledWith(null, null);
  });

  it("mantém a resposta completa em array quando a paginação não é solicitada", async () => {
    listCompanies.mockResolvedValue([{ id: "c1", contacts: [{ id: "p1" }] }]);
    const response = await GET(getRequest("?page=2&pageSize=50&q=contato"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([{ id: "c1", contacts: [{ id: "p1" }] }]);
    expect(listCompanies).toHaveBeenCalledWith("contato", null);
    expect(listCompanySummaries).not.toHaveBeenCalled();
  });

  it("retorna 503 sem detalhes internos quando falha a consulta paginada", async () => {
    listCompanySummaries.mockRejectedValue(new Error("falha SQL"));
    const response = await GET(getRequest("?view=list&paginated=1"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Não foi possível carregar as empresas." });
  });

  it("retorna 503 sem expor detalhes quando falha a consulta de referências", async () => {
    listCompanyContactOptions.mockRejectedValue(new Error("detalhe privado"));
    const response = await GET(getRequest("?view=references"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Não foi possível carregar as empresas." });
  });

  it("lista clientes sem busca quando nenhum parâmetro é informado", async () => {
    listCompanies.mockResolvedValue([
      { id: "client-1", company_name: "Empresa", company_id: "parent-1" },
    ]);

    const response = await GET(getRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: "client-1", company_name: "Empresa", company_id: "parent-1" },
    ]);
    expect(listCompanies).toHaveBeenCalledWith(null, null);
  });

  it("aplica trim e repassa a busca", async () => {
    listCompanies.mockResolvedValue([]);

    const response = await GET(getRequest("?q=%20alfa%20"));

    expect(response.status).toBe(200);
    expect(listCompanies).toHaveBeenCalledWith("alfa", null);
  });

  it("trata busca vazia ou só de espaços como null", async () => {
    listCompanies.mockResolvedValue([]);

    const response = await GET(getRequest("?q=%20%20%20"));

    expect(response.status).toBe(200);
    expect(listCompanies).toHaveBeenCalledWith(null, null);
  });

  it("retorna 503 sem vazar detalhes quando o repositório falha", async () => {
    listCompanies.mockRejectedValue(new Error("database is locked"));

    const response = await GET(getRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível carregar as empresas.",
    });
    expect(console.error).toHaveBeenCalled();
  });

  it("retorna opções compactas com compact=1", async () => {
    listCompanyOptions.mockResolvedValue([
      { id: "client-1", company_name: "Empresa", trade_name: null, is_active: true },
    ]);

    const response = await GET(getRequest("?compact=1"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: "client-1", company_name: "Empresa", trade_name: null, is_active: true },
    ]);
    expect(listCompanyOptions).toHaveBeenCalledWith(false);
    expect(listCompanies).not.toHaveBeenCalled();
  });

  it("retorna opções compactas com compact=true", async () => {
    listCompanyOptions.mockResolvedValue([]);

    const response = await GET(getRequest("?compact=true"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([]);
    expect(listCompanyOptions).toHaveBeenCalledWith(false);
    expect(listCompanies).not.toHaveBeenCalled();
  });

  it("inclui clientes inativos quando compact=1&include_inactive=1", async () => {
    listCompanyOptions.mockResolvedValue([
      { id: "client-1", company_name: "Ativa", trade_name: null, is_active: true },
      { id: "client-2", company_name: "Inativa", trade_name: null, is_active: false },
    ]);

    const response = await GET(getRequest("?compact=1&include_inactive=1"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toHaveLength(2);
    expect(listCompanyOptions).toHaveBeenCalledWith(true);
  });

  it("ignora compact com valor não reconhecido e segue a listagem normal", async () => {
    listCompanies.mockResolvedValue([{ id: "client-1", company_name: "Empresa" }]);

    const response = await GET(getRequest("?compact=0"));

    expect(response.status).toBe(200);
    expect(listCompanies).toHaveBeenCalledWith(null, null);
    expect(listCompanyOptions).not.toHaveBeenCalled();
  });
});

describe("POST /api/companies", () => {
  beforeEach(() => {
    createCompany.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    ["ausente", {}],
    ["em branco", { company_name: "   " }],
    ["só espaços", { company_name: " \t " }],
  ])("retorna 400 quando o nome da empresa está %s", async (_label, body) => {
    const response = await POST(postRequest(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe o nome da empresa.",
    });
    expect(createCompany).not.toHaveBeenCalled();
  });

  it("cria o cliente e retorna 201", async () => {
    createCompany.mockResolvedValue({
      id: "client-1",
      company_name: "Empresa",
    });

    const payload = { company_name: "  Empresa  " };
    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      id: "client-1",
      company_name: "Empresa",
    });
    expect(createCompany).toHaveBeenCalledWith(payload);
  });

  it("rejeita campos legados e canônicos conflitantes", async () => {
    const response = await POST(
      postRequest({
        company_name: "Empresa",
        client_id: "client-1",
        company_id: "company-2",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Dados inválidos." });
    expect(createCompany).not.toHaveBeenCalled();
  });

  it("rejeita corpo que não é JSON com 400", async () => {
    const response = await POST(rawPostRequest("não é json"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(createCompany).not.toHaveBeenCalled();
  });

  it.each([
    ["array", "[]"],
    ["nulo", "null"],
  ])("rejeita corpo %s com 400", async (_, body) => {
    const response = await POST(rawPostRequest(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(createCompany).not.toHaveBeenCalled();
  });

  it("retorna 500 sem vazar detalhes quando o repositório falha", async () => {
    createCompany.mockRejectedValue(new Error("database is locked"));

    const response = await POST(postRequest({ company_name: "Empresa" }));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível cadastrar a empresa.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});
