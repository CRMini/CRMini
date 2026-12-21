import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import ContactsView from "./contacts-view";

function ok(body: unknown) {
  return { ok: true, json: async () => Array.isArray(body)
    ? { items: body, page: 1, pageSize: 25, hasMore: false }
    : body } as Response;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Lista de contatos", () => {
  it("navega entre páginas globais e reinicia ao mudar tamanho e filtros", async () => {
    const contact = (id: string, full_name: string, lead_id?: string) => ({
      id, full_name, lead_id: lead_id ?? null,
      company_id: lead_id ? null : "company-1",
      company_name: "Aurora", is_primary: false, is_active: true,
    });
    const first = contact("company-contact", "Ana");
    const second = contact("lead-contact", "Bia", "lead-1");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const request = String(url);
      return ok({
        items: request.includes("page=2") ? [second] : [first],
        page: request.includes("page=2") ? 2 : 1,
        pageSize: request.includes("pageSize=50") ? 50 : 25,
        hasMore: !request.includes("page=2") && !request.includes("pageSize=50"),
      });
    });
    render(<ContactsView />);
    const nav = await screen.findByRole("navigation", { name: "Páginas de contatos" });
    expect(within(nav).getByRole("combobox", { name: "Contatos por página" })).toHaveValue("25");
    expect(within(nav).getByRole("button", { name: "Próxima" })).toBeEnabled();
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Anterior" })).toBeDisabled();
    fireEvent.click(within(nav).getByRole("button", { name: "Próxima" }));
    await screen.findByText("Bia");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/contacts?paginated=1&page=2&pageSize=25");
    expect(screen.getByRole("link", { name: "Aurora" })).toHaveAttribute("href", "/leads/lead-1");
    expect(within(screen.getByRole("navigation", { name: "Páginas de contatos" })).getByRole("button", { name: "Próxima" })).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "Contatos por página" }), { target: { value: "50" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/contacts?paginated=1&page=1&pageSize=50"));
    await screen.findByText("Ana");
    expect(within(screen.getByRole("navigation", { name: "Páginas de contatos" })).getByText("Página 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Contatos inativos" }));
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/contacts?include_inactive=1&paginated=1&page=1&pageSize=50"));
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por segmento" }), { target: { value: "Tecnologia da Informação" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/contacts?segment=Tecnologia+da+Informa%C3%A7%C3%A3o&include_inactive=1&paginated=1&page=1&pageSize=50",
    ));
  });

  it("recua ao encontrar página vazia e mantém o estado vazio sem navegação", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => ok({
      items: String(url).includes("page=2") ? [] : [{
        id: "contact-1", full_name: "Exemplo", company_id: "company-1",
        company_name: "Empresa", is_primary: false, is_active: true,
      }],
      page: String(url).includes("page=2") ? 2 : 1, pageSize: 25, hasMore: true,
    }));
    render(<ContactsView />);
    fireEvent.click(within(await screen.findByRole("navigation", { name: "Páginas de contatos" })).getByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/contacts?paginated=1&page=1&pageSize=25",
      "/api/contacts?paginated=1&page=2&pageSize=25",
      "/api/contacts?paginated=1&page=1&pageSize=25",
    ]);
    expect(within(await screen.findByRole("navigation", { name: "Páginas de contatos" })).getByText("Página 1")).toBeInTheDocument();
  });
  it("exibe carregamento e não vazio enquanto a primeira resposta está pendente", async () => {
    let resolve!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<ContactsView />);
    expect(screen.getByRole("status")).toHaveTextContent("Carregando contatos");
    expect(screen.queryByRole("heading", { name: "Nenhum contato encontrado" })).not.toBeInTheDocument();
    resolve(ok([]));
    expect(await screen.findByRole("heading", { name: "Nenhum contato encontrado" })).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de contatos" });
    expect(within(pagination).getByRole("combobox", { name: "Contatos por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeDisabled();
  });

  it("apresenta erro após falha ao carregar", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Falha ao carregar contatos."));
    render(<ContactsView />);
    expect(await screen.findByText("Falha ao carregar contatos.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Nenhum contato encontrado" })).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe os contatos retornados pela API", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "contact-1",
          full_name: "Pessoa Exemplo",
          job_title: "Analista",
          email: "pessoa@example.com",
          is_primary: true,
          is_active: true,
          company_id: "client-1",
          company_name: "Empresa Alfa",
          industry: "Tecnologia",
        },
      ]),
    );

    render(<ContactsView />);

    expect(await screen.findByText("Pessoa Exemplo")).toBeInTheDocument();
    expect(screen.getByText("1 contato(s) nesta página")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Nenhum contato encontrado" }),
    ).not.toBeInTheDocument();
  });

  it("separa e-mail e cargo e exibe somente a data da última atualização em São Paulo", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "contact-1", full_name: "Pessoa Exemplo", is_primary: false,
          is_active: true, company_id: "client-1", company_name: "Empresa Alfa",
          job_title: "Coordenação", email: "pessoa@example.test",
          updated_at: "2025-01-10T01:30:00.000Z", birthday: "1990-02-03",
        },
        {
          id: "contact-2", full_name: "Pessoa Sem Data", is_primary: false,
          is_active: true, company_id: "client-1", company_name: "Empresa Alfa",
        },
      ]),
    );

    render(<ContactsView />);
    const row = (await screen.findByText("Pessoa Exemplo")).closest(".contact-row") as HTMLElement;
    const table = screen.getByRole("table", { name: "Lista de contatos" });
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent || header.getAttribute("aria-label"))).toEqual([
      "Contato", "Empresa/Lead", "E-mail", "Telefone", "Cargo",
      "Última Atualização", "Proprietário", "Ações",
    ]);
    const cells = within(row).getAllByRole("cell");
    expect(cells).toHaveLength(8);
    expect(cells[0]).toHaveTextContent("Pessoa Exemplo");
    expect(cells[0]).not.toHaveTextContent("Coordenação");
    expect(cells[0]).not.toHaveTextContent("pessoa@example.test");
    expect(cells[1]).toHaveTextContent("Empresa Alfa");
    expect(cells[2]).toHaveTextContent("pessoa@example.test");
    expect(within(cells[2]).getByRole("link")).toHaveAttribute("href", "mailto:pessoa@example.test");
    expect(cells[4]).toHaveTextContent("Coordenação");
    expect(cells[5]).toHaveTextContent("09/01/2025");
    expect(cells[5]).not.toHaveTextContent("22:30");
    expect(cells[6]).toHaveTextContent("Não disponível");
    expect(cells[7]).toHaveAttribute("data-label", "Ações");
    expect(within(cells[7]).getByRole("link", { name: "Editar contato Pessoa Exemplo" })).toBeInTheDocument();
    expect(within(row).queryByText("Aniversário")).not.toBeInTheDocument();
    expect(within(row).queryByText("03/02/1990")).not.toBeInTheDocument();
    const missingRow = screen.getByText("Pessoa Sem Data").closest(".contact-row") as HTMLElement;
    expect(within(missingRow).getAllByRole("cell")[5]).toHaveTextContent("—");
    expect(within(missingRow).getAllByRole("cell")[2]).toHaveTextContent("—");
    expect(within(missingRow).getAllByRole("cell")[4]).toHaveTextContent("—");
  });

  it("carrega a primeira listagem imediatamente, sem debounce", () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(ok([]));

    render(<ContactsView />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/contacts?paginated=1&page=1&pageSize=25");
  });

  it("aplica debounce nas buscas subsequentes", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(ok([]));

    render(<ContactsView />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Buscar contatos"), {
      target: { value: "alfa" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(199);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/contacts?q=alfa&paginated=1&page=1&pageSize=25");
  });

  it("ignora a resposta de uma busca anterior quando uma nova busca já resolveu", async () => {
    vi.useFakeTimers();
    let resolveInitial!: (response: Response) => void;
    let resolveSearch!: (response: Response) => void;
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolveInitial = done;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolveSearch = done;
          }),
      );

    render(<ContactsView />);
    fireEvent.change(screen.getByLabelText("Buscar contatos"), {
      target: { value: "beta" },
    });

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/contacts?q=beta&paginated=1&page=1&pageSize=25");

    resolveSearch(
      ok([
        {
          id: "contact-2",
          full_name: "Pessoa Beta",
          is_primary: false,
          is_active: true,
          company_id: "client-2",
          company_name: "Empresa Beta",
        },
      ]),
    );
    await flush();

    expect(screen.getByText("Pessoa Beta")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    resolveInitial(
      ok([
        {
          id: "contact-1",
          full_name: "Pessoa Alfa",
          is_primary: false,
          is_active: true,
          company_id: "client-1",
          company_name: "Empresa Alfa",
        },
      ]),
    );
    await flush();

    expect(screen.getByText("Pessoa Beta")).toBeInTheDocument();
    expect(screen.queryByText("Pessoa Alfa")).not.toBeInTheDocument();
    expect(screen.getByText("1 contato(s) nesta página")).toBeInTheDocument();
  });

  it("exibe o link de edição em cada linha apontando para o contato", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "contact-1",
          full_name: "Pessoa Exemplo",
          is_primary: true,
          is_active: true,
          company_id: "client-1",
          company_name: "Empresa Alfa",
        },
        {
          id: "contact-2",
          full_name: "Pessoa Beta",
          is_primary: false,
          is_active: true,
          company_id: "client-2",
          company_name: "Empresa Beta",
        },
      ]),
    );

    render(<ContactsView />);

    const firstRow = (await screen.findByText("Pessoa Exemplo")).closest(
      ".contact-row",
    )!;
    const secondRow = screen.getByText("Pessoa Beta").closest(".contact-row")!;
    const firstEditLink = within(firstRow).getByRole("link", { name: "Editar contato Pessoa Exemplo" });
    const secondEditLink = within(secondRow).getByRole("link", { name: "Editar contato Pessoa Beta" });

    expect(firstEditLink).toHaveAttribute(
      "href",
      "/contatos/contact-1",
    );
    expect(secondEditLink).toHaveAttribute(
      "href",
      "/contatos/contact-2",
    );
    expect(screen.getAllByRole("link", { name: "Editar contato Pessoa Exemplo" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Editar contato Pessoa Beta" })).toHaveLength(1);
    expect(firstEditLink.closest(".contact-row")).toBe(firstRow);
    expect(firstEditLink.closest(".contact-name-line")).toBeNull();
    expect(secondEditLink.closest(".contact-row")).toBe(secondRow);
    expect(secondEditLink.closest(".contact-name-line")).toBeNull();
  });

  it("usa botões de pictograma com tooltip nas ações da linha", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "contact-1",
          full_name: "Pessoa Exemplo",
          is_primary: true,
          is_active: true,
          company_id: "client-1",
          company_name: "Empresa Alfa",
        },
      ]),
    );

    render(<ContactsView />);

    const row = (await screen.findByText("Pessoa Exemplo")).closest(
      ".contact-row",
    ) as HTMLElement;
    const editLink = within(row).getByRole("link", {
      name: "Editar contato Pessoa Exemplo",
    });
    const deactivateButton = within(row).getByRole("button", {
      name: "Desativar contato Pessoa Exemplo",
    });

    expect(editLink).toHaveClass("row-action");
    expect(editLink).toHaveAttribute(
      "data-tooltip",
      "Editar contato Pessoa Exemplo",
    );
    expect(editLink.querySelector('[aria-hidden="true"]')).toHaveTextContent(
      "✎",
    );

    expect(deactivateButton).toHaveAttribute(
      "class",
      "row-action row-action--danger",
    );
    expect(deactivateButton).toHaveAttribute(
      "data-tooltip",
      "Desativar contato Pessoa Exemplo",
    );
    expect(
      deactivateButton.querySelector('[aria-hidden="true"]'),
    ).toHaveTextContent("⊘");
    expect(editLink.closest(".contact-row-actions")).not.toBeNull();
    expect(deactivateButton.closest(".contact-row-actions")).not.toBeNull();
  });

  it("leva ao formulário de novo contato a partir do cabeçalho", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], page: 1, pageSize: 25, hasMore: false }),
    } as Response);

    render(<ContactsView />);

    expect(
      screen.getByRole("link", { name: "Importar do LinkedIn" }),
    ).toHaveAttribute("href", "/contatos/importar");

    expect(
      screen.getByRole("link", { name: "＋ Novo contato" }),
    ).toHaveAttribute("href", "/contatos/novo");
    expect(
      await screen.findByRole("heading", {
        name: "Nenhum contato encontrado",
      }),
    ).toBeInTheDocument();
  });

  it("consulta inativos ao marcar Contatos inativos e exibe o marcador", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "contact-1",
          full_name: "Pessoa Ativa",
          is_primary: true,
          is_active: true,
          company_id: "client-1",
          company_name: "Empresa Alfa",
        },
        {
          id: "contact-2",
          full_name: "Pessoa Inativa",
          is_primary: false,
          is_active: false,
          company_id: "client-1",
          company_name: "Empresa Alfa",
        },
      ]),
    );

    render(<ContactsView />);
    expect(await screen.findByText("Pessoa Ativa")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Contatos inativos" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/contacts?include_inactive=1&paginated=1&page=1&pageSize=25",
      ),
    );
    expect(await screen.findByText(/Pessoa Inativa/)).toHaveTextContent(
      "Pessoa Inativa (Desativado)",
    );
  });

  it("desativa o contato após confirmação e remove a linha da listagem padrão", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    let active = true;
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        if (init?.method === "PATCH") {
          active = false;
          return ok({ id: "contact-1", full_name: "Pessoa Exemplo", is_active: false });
        }
        return ok(active ? [
          {
            id: "contact-1",
            full_name: "Pessoa Exemplo",
            is_primary: true,
            is_active: true,
            company_id: "client-1",
            company_name: "Empresa Alfa",
          },
        ] : []);
      });

    render(<ContactsView />);
    fireEvent.click(await screen.findByRole("button", { name: "Desativar contato Pessoa Exemplo" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/contacts/contact-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ is_active: false }),
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByText("Pessoa Exemplo")).not.toBeInTheDocument(),
    );
    expect(confirmSpy).toHaveBeenCalledWith(
      "Desativar este contato? O histórico será preservado.",
    );
    expect(screen.getByText("0 contato(s) nesta página")).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it("recarrega após desativar o último contato da página e volta à página anterior", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let active = true;
    const contact = (id: string, full_name: string) => ({
      id, full_name, company_id: "company-1", company_name: "Empresa",
      is_primary: false, is_active: true,
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (init?.method === "PATCH") {
        active = false;
        return ok({ id: "second", is_active: false });
      }
      const page = String(url).includes("page=2") ? 2 : 1;
      return ok({
        items: page === 2
          ? (active ? [contact("second", "Segundo")] : [])
          : [contact("first", "Primeiro")],
        page, pageSize: 25, hasMore: page === 1 && active,
      });
    });
    render(<ContactsView />);
    fireEvent.click(within(await screen.findByRole("navigation", { name: "Páginas de contatos" })).getByRole("button", { name: "Próxima" }));
    fireEvent.click(await screen.findByRole("button", { name: "Desativar contato Segundo" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/contacts?paginated=1&page=1&pageSize=25",
      "/api/contacts?paginated=1&page=2&pageSize=25",
      "/api/contacts/second",
      "/api/contacts?paginated=1&page=2&pageSize=25",
      "/api/contacts?paginated=1&page=1&pageSize=25",
    ]);
    expect(await screen.findByText("Primeiro")).toBeInTheDocument();
    expect(screen.queryByText("Segundo")).not.toBeInTheDocument();
    expect(within(await screen.findByRole("navigation", { name: "Páginas de contatos" })).getByText("Página 1")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Nenhum contato encontrado" })).not.toBeInTheDocument();
  });

  it("reativa o contato via PATCH e atualiza o marcador na linha", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        if (init?.method === "PATCH")
          return ok({ id: "contact-2", full_name: "Pessoa Inativa", is_active: true, updated_at: "2025-01-10T01:30:00.000Z" });
        if (String(input).includes("include_inactive=1"))
          return ok([
            {
              id: "contact-2",
              full_name: "Pessoa Inativa",
              is_primary: false,
              is_active: false,
              company_id: "client-1",
              company_name: "Empresa Alfa",
            },
          ]);
        return ok([]);
      });

    render(<ContactsView />);
    expect(
      await screen.findByRole("heading", { name: "Nenhum contato encontrado" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Contatos inativos" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reativar contato Pessoa Inativa" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/contacts/contact-2",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ is_active: true }),
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByText(/Pessoa Inativa/)).not.toHaveTextContent(
        "(Desativado)",
      ),
    );
    expect(screen.getByText("Pessoa Inativa")).toBeInTheDocument();
    const row = screen.getByText("Pessoa Inativa").closest(".contact-row") as HTMLElement;
    expect(within(row).getByText("09/01/2025")).toBeInTheDocument();
    expect(within(row).queryByText("22:30")).not.toBeInTheDocument();
  });

  it("preserva a data anterior se o PATCH não devolver updated_at", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (init?.method === "PATCH") return ok({ is_active: true });
      if (String(input).includes("include_inactive=1"))
        return ok([{
          id: "contact-1", full_name: "Pessoa Inativa", is_active: false,
          is_primary: false, company_id: "client-1", company_name: "Empresa Alfa",
          updated_at: "2025-01-10T01:30:00.000Z",
        }]);
      return ok([]);
    });

    render(<ContactsView />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Contatos inativos" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reativar contato Pessoa Inativa" }));
    const row = (await screen.findByText("Pessoa Inativa")).closest(".contact-row") as HTMLElement;
    await waitFor(() => expect(within(row).getByRole("button", { name: "Desativar contato Pessoa Inativa" })).toBeInTheDocument());
    expect(within(row).getByText("09/01/2025")).toBeInTheDocument();
    expect(within(row).queryByText("22:30")).not.toBeInTheDocument();
  });

  it("mantém a linha quando a desativação é cancelada", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        ok([
          {
            id: "contact-1",
            full_name: "Pessoa Exemplo",
            is_primary: true,
            is_active: true,
            company_id: "client-1",
            company_name: "Empresa Alfa",
          },
        ]),
      );

    render(<ContactsView />);
    fireEvent.click(await screen.findByRole("button", { name: "Desativar contato Pessoa Exemplo" }));

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("Pessoa Exemplo")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === "PATCH",
      ),
    ).toBe(false);
  });
});
