import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { createContact, listContacts, listContactPage } = vi.hoisted(() => ({
  createContact: vi.fn(),
  listContacts: vi.fn(),
  listContactPage: vi.fn(),
}));
vi.mock("@/lib/repositories/contacts", () => ({ listContacts, listContactPage, createContact }));
const { getUserName } = vi.hoisted(() => ({ getUserName: vi.fn() }));
vi.mock("@/lib/repositories/settings", () => ({ getUserName }));
import { GET, POST } from "./route";

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function getRequest(query = "") {
  return new NextRequest(`http://localhost/api/contacts${query}`);
}

describe("GET /api/contacts", () => {
  beforeEach(() => {
    listContacts.mockReset();
    listContactPage.mockReset();
    listContactPage.mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("pagina globalmente com filtros, defaults e último item sem alterar o array legado", async () => {
    const rows = Array.from({ length: 26 }, (_, index) => ({ id: `contact-${index}` }));
    listContactPage.mockResolvedValueOnce(rows).mockResolvedValueOnce(rows.slice(0, 1));
    const response = await GET(getRequest(
      "?paginated=1&page=2&pageSize=25&q=%20alfa%20&segment=%20Tecnologia%20&include_inactive=true",
    ));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      items: rows.slice(0, 25), page: 2, pageSize: 25, hasMore: true,
    });
    expect(listContactPage).toHaveBeenCalledWith("alfa", "Tecnologia", true, { limit: 26, offset: 25 });
    expect(listContacts).not.toHaveBeenCalled();
    const last = await GET(getRequest("?paginated=true"));
    await expect(last.json()).resolves.toEqual({
      items: rows.slice(0, 1), page: 1, pageSize: 25, hasMore: false,
    });
    expect(listContactPage).toHaveBeenLastCalledWith(null, null, false, { limit: 26, offset: 0 });
  });

  it.each([25, 50, 100])("aceita tamanho %i e lista vazia", async (size) => {
    const response = await GET(getRequest(`?paginated=1&page=2&pageSize=${size}`));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ items: [], page: 2, pageSize: size, hasMore: false });
    expect(listContactPage).toHaveBeenCalledWith(null, null, false, { limit: size + 1, offset: size });
  });

  it("aceita o deslocamento máximo e recusa o próximo", async () => {
    const maxPage = Math.floor(2_147_483_647 / 100) + 1;
    const response = await GET(getRequest(`?paginated=1&page=${maxPage}&pageSize=100`));
    expect(response.status).toBe(200);
    expect(listContactPage).toHaveBeenCalledWith(null, null, false, {
      limit: 101, offset: (maxPage - 1) * 100,
    });
    listContactPage.mockClear();
    const invalid = await GET(getRequest(`?paginated=1&page=${maxPage + 1}&pageSize=100`));
    expect(invalid.status).toBe(400);
    expect(listContactPage).not.toHaveBeenCalled();
  });

  it.each(["paginated=", "paginated=0", "paginated=1&page=0", "paginated=1&page=-1", "paginated=1&page=01", "paginated=1&page=1.5", "paginated=1&page=9007199254740992", "paginated=1&pageSize=0", "paginated=1&pageSize=26", "paginated=1&pageSize=01"])(
    "rejeita %s sem consultar o banco",
    async (query) => {
      const response = await GET(getRequest(`?${query}`));
      expect(response.status).toBe(400);
      expect((await response.json()).error).toMatch(/inválid/);
      expect(listContactPage).not.toHaveBeenCalled();
      expect(listContacts).not.toHaveBeenCalled();
    },
  );

  it("oculta falha do repositório paginado", async () => {
    listContactPage.mockRejectedValueOnce(new Error("SQL private"));
    const response = await GET(getRequest("?paginated=1"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Não foi possível carregar os contatos." });
  });

  it("lista apenas contatos ativos por padrão", async () => {
    listContacts.mockResolvedValue([{ id: "contact-1", is_active: true, updated_at: "2025-01-10T01:30:00.000Z" }]);

    const response = await GET(getRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { id: "contact-1", is_active: true, updated_at: "2025-01-10T01:30:00.000Z" },
    ]);
    expect(listContacts).toHaveBeenCalledWith(null, null, false);
  });

  it("inclui desativados quando include_inactive=1", async () => {
    listContacts.mockResolvedValue([
      { id: "contact-1", is_active: true },
      { id: "contact-2", is_active: false },
    ]);

    const response = await GET(getRequest("?include_inactive=1"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toHaveLength(2);
    expect(listContacts).toHaveBeenCalledWith(null, null, true);
  });

  it("aceita include_inactive=true e repassa busca e segmento", async () => {
    listContacts.mockResolvedValue([]);

    const response = await GET(
      getRequest("?include_inactive=true&q=alfa&segment=Ind%C3%BAstria"),
    );

    expect(response.status).toBe(200);
    expect(listContacts).toHaveBeenCalledWith("alfa", "Indústria", true);
  });

  it("retorna 503 sem vazar detalhes quando o repositório falha", async () => {
    listContacts.mockRejectedValue(new Error("database is locked"));

    const response = await GET(getRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível carregar os contatos.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});

describe("POST /api/contacts", () => {
  beforeEach(() => {
    createContact.mockReset();
    getUserName.mockReset();
    getUserName.mockResolvedValue(null);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("cria contato vinculado ao Lead sem empresa e aplica proprietário padrão", async () => {
    getUserName.mockResolvedValue("Responsável");
    createContact.mockResolvedValue({ id: "contact-lead", lead_id: "lead-1", full_name: "Pessoa" });
    const response = await POST(postRequest({ full_name: "Pessoa", lead_id: "lead-1" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ lead_id: "lead-1" });
    expect(createContact).toHaveBeenCalledWith({
      full_name: "Pessoa", lead_id: "lead-1", owner_name: "Responsável",
    });
  });

  it("recusa dois vínculos antes de chamar o repositório", async () => {
    const response = await POST(postRequest({ full_name: "Pessoa", lead_id: "lead-1", company_id: "company-1" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Selecione apenas um Lead ou uma Empresa." });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("retorna 404 para Lead qualificado ou inativo recusado pelo repositório", async () => {
    createContact.mockResolvedValue(undefined);
    const response = await POST(postRequest({ full_name: "Pessoa", lead_id: "lead-qualificado" }));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Lead não encontrado, inativo ou qualificado." });
    expect(createContact).toHaveBeenCalledWith({ full_name: "Pessoa", lead_id: "lead-qualificado" });
  });

  it("rejects missing required contact and client", async () => {
    const response = await POST(postRequest({ full_name: " " }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Informe o nome do contato.",
    });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("rejeita corpo que não é JSON", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "não é json",
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Dados inválidos." });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("exige apenas o nome para recusar o contato", async () => {
    const response = await POST(
      postRequest({ full_name: "   ", company_id: "client-id" }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Informe o nome do contato.",
    });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("exige o cliente vinculado", async () => {
    const response = await POST(postRequest({ full_name: "Nome" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Selecione uma empresa." });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("recusa cliente em branco", async () => {
    const response = await POST(
      postRequest({ full_name: "Nome", company_id: "   " }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Selecione uma empresa." });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("creates contact with associated client", async () => {
    createContact.mockResolvedValue({ id: "contact-id", company_id: "client-id", full_name: "Nome" });
    const payload = { full_name: "Nome", company_id: "client-id" };
    const response = await POST(postRequest(payload));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id: "contact-id",
      company_id: "client-id",
      full_name: "Nome",
    });
    expect(createContact).toHaveBeenCalledWith({
      full_name: "Nome",
      company_id: "client-id",
    });
  });

  it("rejeita campos de cliente legados e canônicos conflitantes", async () => {
    const response = await POST(
      postRequest({
        full_name: "Nome",
        client_id: "client-1",
        company_id: "company-2",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Dados inválidos." });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("returns not found for an unavailable client", async () => {
    createContact.mockResolvedValue(undefined);
    const response = await POST(postRequest({ full_name: "Nome", company_id: "missing" }));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Empresa não encontrada ou inativa.",
    });
  });

  it("retorna 500 sem vazar detalhes quando o repositório falha", async () => {
    createContact.mockRejectedValue(new Error("database is locked"));
    const response = await POST(postRequest({ full_name: "Nome", company_id: "client-id" }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "Não foi possível cadastrar o contato.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});
