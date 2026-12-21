import { readFileSync } from "node:fs";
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

import CompaniesView from "./companies-view";

function ok(body: unknown) {
  return { ok: true, json: async () => Array.isArray(body)
    ? { items: body, page: 1, pageSize: 25, hasMore: false }
    : body } as Response;
}

function failed(body: unknown) {
  return { ok: false, json: async () => body } as Response;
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

describe("Lista de empresas", () => {
  it("navega entre páginas, permite escolher 50 e reinicia ao filtrar", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const params = new URL(String(input), "http://localhost").searchParams;
      const current = Number(params.get("page"));
      return ok({
        items: [{ id: `c${current}`, company_name: `Empresa ${current}`, is_active: true }],
        page: current,
        pageSize: Number(params.get("pageSize")),
        hasMore: current === 1 && !params.has("q"),
      });
    });
    render(<CompaniesView />);
    expect(await screen.findByText("Empresa 1")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de empresas" });
    expect(within(pagination).getByRole("combobox", { name: "Empresas por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Empresa 2")).toBeInTheDocument();
    expect(screen.getByText("Página 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    expect(await screen.findByText("Empresa 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Empresa 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Empresas por página"), { target: { value: "50" } });
    expect(await screen.findByText("Página 1")).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/companies?active=true&view=list&paginated=1&page=1&pageSize=50",
    ));
    fireEvent.change(screen.getByLabelText("Filtrar por situação"), { target: { value: "false" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/companies?active=false&view=list&paginated=1&page=1&pageSize=50",
    ));
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Empresa 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Buscar empresas"), { target: { value: "Pessoa" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/companies?active=false&view=list&paginated=1&page=1&pageSize=50&q=Pessoa",
    ));
    expect(screen.getByText("Página 1")).toBeInTheDocument();
  });

  it("volta à página anterior quando a última empresa da página é desativada", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ items: [{ id: "c1", company_name: "Primeira", is_active: true }], hasMore: true }))
      .mockResolvedValueOnce(ok({ items: [{ id: "c2", company_name: "Segunda", is_active: true }], hasMore: false }))
      .mockResolvedValueOnce({ ok: true, status: 204 } as Response)
      .mockResolvedValueOnce(ok({ items: [], hasMore: false }))
      .mockResolvedValueOnce(ok({ items: [{ id: "c1", company_name: "Primeira", is_active: true }], hasMore: false }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<CompaniesView />);
    fireEvent.click(await screen.findByRole("button", { name: "Próxima" }));
    fireEvent.click(await screen.findByRole("button", { name: /Remover ou desativar empresa Segunda/ }));
    expect(await screen.findByText("Primeira")).toBeInTheDocument();
    expect(screen.getByText("Página 1")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/companies?active=true&view=list&paginated=1&page=1&pageSize=25");
  });
  it("mantém tooltip CSS de ação legível para nome de empresa longo sem recorte pela lista", async () => {
    const name = `Empresa ${"NomeExtenso".repeat(30)}`;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([{ id: "client-1", company_name: name, is_active: true, contacts: [] }]),
    );

    const stylesheet = document.createElement("style");
    stylesheet.textContent = readFileSync("src/app/globals.css", "utf8");
    document.head.append(stylesheet);
    try {
      render(<CompaniesView />);
      const button = await screen.findByRole("button", {
        name: `Remover ou desativar empresa ${name}`,
      });
      expect(button).toHaveAttribute(
        "data-tooltip",
        `Remover ou desativar empresa ${name}`,
      );
      expect(button).not.toHaveAttribute("title");
      expect(getComputedStyle(button.closest(".client-list")!).overflow).toBe("visible");

      // jsdom não calcula geometria de pseudo-elementos; verifica as regras CSSOM
      // aplicadas ao botão real, em vez de buscar texto no arquivo CSS.
      const tooltip = Array.from(stylesheet.sheet!.cssRules)
        .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
        .find((rule) =>
          rule.selectorText.endsWith(".row-action::after") &&
          button.matches(rule.selectorText.replace("::after", "")),
        );
      expect(tooltip).toBeDefined();
      expect(tooltip!.style.whiteSpace).toBe("normal");
      expect(tooltip!.style.overflowWrap).toBe("anywhere");
      expect(tooltip!.style.width).toBe("max-content");
      expect(tooltip!.style.maxWidth).toContain("100vw");
    } finally {
      stylesheet.remove();
    }
  });

  it("mostra carregamento sem exibir o vazio enquanto a primeira resposta está pendente", async () => {
    let resolve!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );

    render(<CompaniesView />);

    expect(screen.getByRole("status")).toHaveTextContent("Carregando empresas");
    expect(
      screen.queryByRole("heading", { name: "Nenhuma empresa cadastrada" }),
    ).not.toBeInTheDocument();

    resolve(ok([]));

    expect(
      await screen.findByRole("heading", { name: "Nenhuma empresa cadastrada" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe as empresas retornadas pela API", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "client-1",
          company_name: "Empresa Alfa",
          trade_name: "Alfa",
          industry: "Tecnologia",
          is_active: true,
          contacts: [],
        },
      ]),
    );

    render(<CompaniesView />);

    expect(await screen.findByText("Empresa Alfa")).toBeInTheDocument();
    expect(screen.getByText("1 empresa nesta página")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Ver detalhes de Empresa Alfa" }),
    ).toHaveAttribute("href", "/empresas/client-1");
    expect(
      screen.getByRole("link", { name: "Editar empresa Empresa Alfa" }),
    ).toHaveAttribute("href", "/empresas/client-1/editar");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Nenhuma empresa cadastrada" }),
    ).not.toBeInTheDocument();
  });

  it("organiza metadados em células próprias alinhadas ao cabeçalho, inclusive valores ausentes", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "c1",
          company_name: "Empresa Alfa",
          trade_name: "Alfa",
          phone: "(11) 3000-0000",
          industry: "Tecnologia",
          last_contact_at: "2026-12-10",
          is_active: true,
           contact_name: "Pessoa Exemplo",
           contact_email: "exemplo@invalid.test",
        },
        {
          id: "c2",
          company_name: "Empresa Beta",
          is_active: false,
          contacts: [],
        },
      ]),
    );

    render(<CompaniesView />);

    const table = await screen.findByRole("table", { name: "Empresas" });
    const labels = ["Empresa", "Contato", "Telefone", "Segmento", "Proprietário", "Último contato", "Ações"];
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual(labels);
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    const header = rows[0];
    expect(header).toHaveClass("company-grid-track");
    for (const row of rows.slice(1)) {
      expect(row).toHaveClass("company-grid-track");
      expect(row.classList.contains("company-grid-track")).toBe(
        header.classList.contains("company-grid-track"),
      );
    }
    for (const row of rows.slice(1)) {
      expect(within(row).getAllByRole("cell")).toHaveLength(8);
      expect(within(row).getAllByRole("cell").slice(1, 7).map((cell) => cell.getAttribute("data-label"))).toEqual(labels.slice(0, 6));
    }
    expect(rows[1].querySelector('[data-label="Telefone"]')).toHaveTextContent("(11) 3000-0000");
    expect(rows[1].querySelector('[data-label="Contato"]')).toHaveTextContent("Pessoa Exemplo");
    expect(rows[1].querySelector('[data-label="Contato"]')).toHaveTextContent("exemplo@invalid.test");
    expect(rows[2].querySelector('[data-label="Contato"]')).toHaveTextContent("Sem contato");
    expect(rows[1].querySelector('[data-label="Segmento"]')).toHaveTextContent("Tecnologia");
    expect(rows[1].querySelector('[data-label="Proprietário"]')).toHaveTextContent("Não disponível");
    expect(rows[1].querySelector('[data-label="Último contato"]')).toHaveTextContent("10/12/2026");
    expect(rows[2].querySelector('[data-label="Telefone"]')).toHaveTextContent("—");
    expect(rows[2].querySelector('[data-label="Último contato"]')).toHaveTextContent("Não registrado");
  });

  it("exibe as ações de linha com pictograma oculto e tooltip igual ao rótulo", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        {
          id: "client-1",
          company_name: "Empresa Alfa",
          is_active: true,
          contacts: [],
        },
      ]),
    );

    render(<CompaniesView />);

    const row = (await screen.findByText("Empresa Alfa")).closest(
      ".client-row",
    ) as HTMLElement;
    const editLink = within(row).getByRole("link", {
      name: "Editar empresa Empresa Alfa",
    });
    const deactivateButton = within(row).getByRole("button", {
      name: "Remover ou desativar empresa Empresa Alfa",
    });

    expect(editLink).toHaveAttribute(
      "data-tooltip",
      "Editar empresa Empresa Alfa",
    );
    expect(editLink).toHaveClass("row-action");
    expect(editLink.querySelector('[aria-hidden="true"]')).toHaveTextContent(
      "✎",
    );

    expect(deactivateButton).toHaveAttribute(
      "data-tooltip",
      "Remover ou desativar empresa Empresa Alfa",
    );
    expect(deactivateButton).toHaveAttribute(
      "class",
      "row-action row-action--danger",
    );
    expect(
      deactivateButton.querySelector('[aria-hidden="true"]'),
    ).toHaveTextContent("⊘");
    expect(editLink.closest(".client-row-actions")).not.toBeNull();
    expect(deactivateButton.closest(".client-row-actions")).not.toBeNull();
  });

  it("exibe o estado vazio quando a API responde sem empresas", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));

    render(<CompaniesView />);

    expect(
      await screen.findByRole("heading", { name: "Nenhuma empresa cadastrada" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 empresas nesta página")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de empresas" });
    expect(within(pagination).getByRole("combobox", { name: "Empresas por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe a mensagem de erro e não o vazio quando a requisição falha", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Falha ao carregar empresas."),
    );

    render(<CompaniesView />);

    expect(await screen.findByText("Falha ao carregar empresas.")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Nenhuma empresa cadastrada" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe o erro da API quando a resposta não é bem-sucedida", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      failed({ error: "Não autorizado." }),
    );

    render(<CompaniesView />);

    expect(await screen.findByText("Não autorizado.")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Nenhuma empresa cadastrada" }),
    ).not.toBeInTheDocument();
  });

  it("carrega a primeira listagem imediatamente, sem debounce", () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(ok([]));

    render(<CompaniesView />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/companies?active=true&view=list&paginated=1&page=1&pageSize=25");
  });

  it("mantém busca e situação juntos na barra de filtros", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<CompaniesView />);
    const filters = screen.getByLabelText("Buscar empresas").closest(".company-filters");
    expect(filters).not.toBeNull();
    expect(within(filters as HTMLElement).getByLabelText("Filtrar por situação")).toBeInTheDocument();
    expect(within(filters as HTMLElement).getByText("0 empresas nesta página")).toBeInTheDocument();
  });

  it("confirma a remoção e atualiza a listagem conforme o resultado no servidor", async () => {
    const company = { id: "c1", company_name: "Empresa Alfa", is_active: true, contacts: [] };
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok([company]))
      .mockResolvedValueOnce({ ok: true, status: 204 } as Response)
      .mockResolvedValueOnce(ok([]));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<CompaniesView />);
    fireEvent.click(await screen.findByRole("button", { name: "Remover ou desativar empresa Empresa Alfa" }));
    expect(await screen.findByRole("heading", { name: "Nenhuma empresa cadastrada" })).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Se houver contatos ou histórico"));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/companies/c1", { method: "DELETE" });
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/companies?active=true&view=list&paginated=1&page=1&pageSize=25");
  });

  it("aplica debounce nas buscas subsequentes", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(ok([]));

    render(<CompaniesView />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Buscar empresas"), {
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
    expect(fetchMock).toHaveBeenLastCalledWith("/api/companies?active=true&view=list&paginated=1&page=1&pageSize=25&q=alfa");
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

    render(<CompaniesView />);
    fireEvent.change(screen.getByLabelText("Buscar empresas"), {
      target: { value: "beta" },
    });

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/companies?active=true&view=list&paginated=1&page=1&pageSize=25&q=beta");

    resolveSearch(
      ok([
        {
          id: "client-2",
          company_name: "Empresa Beta",
          is_active: true,
          contacts: [],
        },
      ]),
    );
    await flush();

    expect(screen.getByText("Empresa Beta")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    resolveInitial(
      ok([
        {
          id: "client-1",
          company_name: "Empresa Alfa",
          is_active: true,
          contacts: [],
        },
      ]),
    );
    await flush();

    expect(screen.getByText("Empresa Beta")).toBeInTheDocument();
    expect(screen.queryByText("Empresa Alfa")).not.toBeInTheDocument();
    expect(screen.getByText("1 empresa nesta página")).toBeInTheDocument();
  });
});
