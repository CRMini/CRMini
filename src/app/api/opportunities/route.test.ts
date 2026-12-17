import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listOpportunities, listOpportunitySummaries, createOpportunity } = vi.hoisted(() => ({
  listOpportunities: vi.fn(),
  listOpportunitySummaries: vi.fn(),
  createOpportunity: vi.fn(),
}));

vi.mock("@/lib/repositories/opportunities", () => ({
  listOpportunities,
  listOpportunitySummaries,
  createOpportunity,
}));

import { GET, POST } from "./route";

function getRequest(query = "") {
  return new NextRequest(`http://localhost/api/opportunities${query}`);
}

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/opportunities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function rawPostRequest(body: string) {
  return new NextRequest("http://localhost/api/opportunities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

const validOpportunity = () => ({
  name: "Projeto de Integração",
  company_id: "client-1",
  contact_id: "contact-1",
});

describe("GET /api/opportunities", () => {
  beforeEach(() => {
    listOpportunities.mockReset();
    listOpportunitySummaries.mockReset();
  });

  it("repassa busca (com trim), cliente e status", async () => {
    listOpportunities.mockResolvedValue([
      { id: "opp-1", company_id: "client-1", name: "Projeto" },
    ]);

    const response = await GET(
      getRequest("?q=%20alfa%20&company_id=client-1&status=Proposta"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: "opp-1", company_id: "client-1", name: "Projeto" },
    ]);
    expect(listOpportunities).toHaveBeenCalledWith(
      "alfa",
      "client-1",
      "Proposta",
    );
  });

  it("trata parâmetros ausentes como null", async () => {
    listOpportunities.mockResolvedValue([]);

    const response = await GET(getRequest());

    expect(response.status).toBe(200);
    expect(listOpportunities).toHaveBeenCalledWith(null, null, null);
  });

  it("retorna 503 quando o repositório falha", async () => {
    listOpportunities.mockRejectedValue(new Error("database is locked"));

    const response = await GET(getRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível carregar as oportunidades.",
    });
  });

  it("retorna projeção paginada com filtros, ordenação e linha extra para hasMore", async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({ id: `opp-${i}`, name: `Projeto ${i}` }));
    listOpportunitySummaries.mockResolvedValue(rows);
    const response = await GET(getRequest("?paginated=true&q=%20jose%20&client_id=client-1&status=Proposta&sort=desc"));
    expect(response.status).toBe(200);
    expect(listOpportunitySummaries).toHaveBeenCalledWith("jose", "client-1", "Proposta", {
      limit: 26, offset: 0, sort: "desc",
    });
    await expect(response.json()).resolves.toEqual({
      items: rows.slice(0, 25), page: 1, pageSize: 25, hasMore: true,
    });
    expect(listOpportunities).not.toHaveBeenCalled();
  });

  it("aceita 100 itens na última página e não informa próxima página", async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: `opp-${i}` }));
    listOpportunitySummaries.mockResolvedValue(rows);
    const response = await GET(getRequest("?paginated=1&page=2&pageSize=100"));
    expect(response.status).toBe(200);
    expect(listOpportunitySummaries).toHaveBeenCalledWith(null, null, null, {
      limit: 101, offset: 100, sort: "asc",
    });
    await expect(response.json()).resolves.toEqual({
      items: rows, page: 2, pageSize: 100, hasMore: false,
    });
  });

  it.each([
    "?paginated=0",
    "?paginated=1&page=0",
    "?paginated=1&page=2.1",
    "?paginated=1&page=-1",
    "?paginated=1&page=999999999999999",
    "?paginated=1&pageSize=101",
    "?paginated=1&pageSize=10",
    "?paginated=1&pageSize=0",
    "?paginated=1&sort=up",
  ])("rejeita parâmetros inválidos antes de acessar dados: %s", async (query) => {
    const response = await GET(getRequest(query));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: query === "?paginated=0" ? "Paginação inválida." : "Página, tamanho ou ordenação inválidos.",
    });
    expect(listOpportunitySummaries).not.toHaveBeenCalled();
    expect(listOpportunities).not.toHaveBeenCalled();
  });

  it("preserva array legado com parâmetros de página quando opt-in ausente", async () => {
    listOpportunities.mockResolvedValue([{ id: "opp-1", company_id: "company-1", notes: "Campo legado" }]);
    const response = await GET(getRequest("?page=3&sort=desc"));
    await expect(response.json()).resolves.toEqual([{ id: "opp-1", company_id: "company-1", notes: "Campo legado" }]);
    expect(listOpportunities).toHaveBeenCalledWith(null, null, null);
    expect(listOpportunitySummaries).not.toHaveBeenCalled();
  });

  it("mantém validação de filtro de empresa conflitante no modo paginado", async () => {
    const response = await GET(getRequest("?paginated=1&company_id=a&client_id=b"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Filtro de empresa inválido." });
    expect(listOpportunitySummaries).not.toHaveBeenCalled();
  });

  it("retorna 503 sem expor detalhes quando a consulta paginada falha", async () => {
    listOpportunitySummaries.mockRejectedValue(new Error("banco indisponível"));
    const response = await GET(getRequest("?paginated=1"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Não foi possível carregar as oportunidades." });
  });
});

describe("POST /api/opportunities", () => {
  beforeEach(() => {
    createOpportunity.mockReset();
  });

  it("valida a receita recorrente e repassa o indicador à persistência", async () => {
    const invalid = await POST(postRequest({ ...validOpportunity(), recurring_revenue: "1" }));
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toEqual({ error: "Receita recorrente inválida." });
    expect(createOpportunity).not.toHaveBeenCalled();
    createOpportunity.mockResolvedValue({ id: "opp-1", recurring_revenue: 1 });
    const valid = await POST(postRequest({ ...validOpportunity(), recurring_revenue: 1 }));
    expect(valid.status).toBe(201);
    expect(createOpportunity).toHaveBeenCalledWith(expect.objectContaining({ recurring_revenue: 1 }));
  });

  it("retorna 400 para corpo JSON malformado", async () => {
    const response = await POST(rawPostRequest("não é json"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Corpo JSON inválido.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it.each([
    ["sem nome", { company_id: "client-1", contact_id: "contact-1" }],
    ["sem cliente", { name: "Projeto", contact_id: "contact-1" }],
    ["sem contato", { name: "Projeto", company_id: "client-1" }],
  ])("retorna 400 informando dados obrigatórios quando %s", async (_label, body) => {
    const response = await POST(postRequest(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe nome, empresa e contato.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("retorna 400 para status inválido", async () => {
    const response = await POST(
      postRequest({ ...validOpportunity(), status: "Inválido" }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Status inválido." });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("rejeita campos de cliente legados e canônicos conflitantes", async () => {
    const response = await POST(
      postRequest({
        ...validOpportunity(),
        client_id: "client-1",
        company_id: "company-2",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe nome, empresa e contato.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("exige motivo para o status Perdida", async () => {
    const response = await POST(
      postRequest({ ...validOpportunity(), status: "Perdida" }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe um motivo apenas para oportunidades perdidas.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("rejeita motivo quando o status não é Perdida", async () => {
    const response = await POST(
      postRequest({
        ...validOpportunity(),
        status: "Ganha",
        loss_reason: "Preço",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Informe um motivo apenas para oportunidades perdidas.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it.each(["value", "budget", "project_hours"])(
    "retorna 400 quando %s é negativo",
    async (key) => {
      const response = await POST(
        postRequest({ ...validOpportunity(), [key]: "-1" }),
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: `O campo ${key} deve ser um número não negativo.`,
      });
      expect(createOpportunity).not.toHaveBeenCalled();
    },
  );

  it("retorna 400 quando value não é numérico", async () => {
    const response = await POST(
      postRequest({ ...validOpportunity(), value: "abc" }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "O campo value deve ser um número não negativo.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("retorna 400 para moeda inválida", async () => {
    const response = await POST(
      postRequest({ ...validOpportunity(), currency: "GBP" }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Moeda inválida." });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("retorna 400 para moeda do budget inválida", async () => {
    const response = await POST(
      postRequest({ ...validOpportunity(), budget_currency: "GBP" }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Moeda do budget inválida.",
    });
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("aceita valores e motivos vazios quando o contrato permite", async () => {
    createOpportunity.mockResolvedValue({ id: "opp-1" });

    const response = await POST(
      postRequest({
        ...validOpportunity(),
        status: "Ganha",
        loss_reason: "",
        value: "",
        budget: "",
        project_hours: "",
        budget_currency: "",
      }),
    );

    expect(response.status).toBe(201);
    expect(createOpportunity).toHaveBeenCalled();
  });

  it("cria a oportunidade e retorna 201", async () => {
    const payload = validOpportunity();
    createOpportunity.mockResolvedValue({
      id: "opp-1",
      name: "Projeto",
      company_id: "client-1",
    });

    const response = await POST(postRequest(payload));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      id: "opp-1",
      name: "Projeto",
      company_id: "client-1",
    });
    expect(createOpportunity).toHaveBeenCalledWith({
      name: "Projeto de Integração",
      company_id: "client-1",
      contact_id: "contact-1",
    });
  });

  it("retorna 400 quando cliente ou contato não são válidos", async () => {
    createOpportunity.mockResolvedValue(null);

    const response = await POST(postRequest(validOpportunity()));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Empresa ativa ou contato válido não encontrado.",
    });
  });

  it("retorna 400 quando o repositório lança exceção", async () => {
    createOpportunity.mockRejectedValue(new Error("database is locked"));

    const response = await POST(postRequest(validOpportunity()));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível cadastrar a oportunidade.",
    });
  });
});
