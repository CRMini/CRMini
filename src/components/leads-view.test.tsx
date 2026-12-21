import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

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

import { formatBrazilDateTime } from "@/lib/brazil-date";
import { LEAD_STATUSES } from "@/lib/lead-status";
import LeadsView from "./leads-view";

function ok(body: unknown) {
  return {
    ok: true,
    json: async () =>
      Array.isArray(body)
        ? { items: body, page: 1, pageSize: 25, hasMore: false }
        : body,
  } as Response;
}

function legacy(body: unknown[]) {
  return { ok: true, json: async () => body } as Response;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function lead(overrides: Record<string, unknown> = {}) {
  return {
    id: "lead-1",
    company_name: "Empresa Alfa Ltda.",
    trade_name: "Alfa",
    tax_id: "12345678000190",
    contact_first_name: "João",
    contact_last_name: "Silva",
    contact_phone: null,
    contact_email: "joao@alfa.com",
    status: "Qualificando",
    lead_source: "Site",
    industry: "Tecnologia",
    segment: "Enterprise",
    city: "São Paulo",
    country: "Brasil",
    updated_at: "2026-11-20T12:00:00.000Z",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
});

describe("Tela de leads", () => {
  it("pagina a Grid, desativa Próxima no fim e mantém o Kanban completo sem paginação", async () => {
    const first = lead({ id: "first", company_name: "Primeira" });
    const last = lead({ id: "last", company_name: "Última" });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const request = String(url);
      if (!request.includes("paginated=1")) return legacy([first, last]);
      if (request.includes("page=2")) return ok({
        items: [last], page: 2, pageSize: 25, hasMore: false,
      });
      return ok({ items: [first], page: 1, pageSize: 25, hasMore: true });
    });
    render(<LeadsView />);
    const navigation = await screen.findByRole("navigation", { name: "Páginas de leads" });
    expect(within(navigation).getByRole("combobox", { name: "Leads por página" })).toHaveValue("25");
    expect(within(navigation).getByRole("button", { name: "Próxima" })).toBeEnabled();
    expect(screen.getByText("Primeira")).toBeInTheDocument();
    expect(screen.queryByText("Última")).not.toBeInTheDocument();
    expect(within(navigation).getByRole("button", { name: "Anterior" })).toBeDisabled();
    fireEvent.click(within(navigation).getByRole("button", { name: "Próxima" }));
    await screen.findByText("Última");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?paginated=1&page=2&pageSize=25");
    const lastNavigation = screen.getByRole("navigation", { name: "Páginas de leads" });
    expect(within(lastNavigation).getByText("Página 2")).toBeInTheDocument();
    expect(within(lastNavigation).getByRole("button", { name: "Próxima" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/leads"));
    expect(screen.queryByRole("navigation", { name: "Páginas de leads" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Leads por página" })).not.toBeInTheDocument();
    expect(await screen.findByText("2 lead(s)")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Kanban de leads" })).toHaveTextContent("Primeira");
    expect(screen.getByRole("region", { name: "Kanban de leads" })).toHaveTextContent("Última");
  });

  it("reinicia a página ao mudar tamanho ou filtros", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const request = String(url);
      if (request.includes("page=2"))
        return ok({ items: [lead({ id: "second" })], page: 2, pageSize: 25, hasMore: false });
      return ok({
        items: [lead()], page: 1,
        pageSize: request.includes("pageSize=50") ? 50 : 25,
        hasMore: !request.includes("status=Novo") && !request.includes("pageSize=50"),
      });
    });
    render(<LeadsView />);
    const navigation = await screen.findByRole("navigation", { name: "Páginas de leads" });
    fireEvent.click(within(navigation).getByRole("button", { name: "Próxima" }));
    await vi.waitFor(() =>
      expect(within(screen.getByRole("navigation", { name: "Páginas de leads" })).getByText("Página 2")).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Leads por página" }), { target: { value: "50" } });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?paginated=1&page=1&pageSize=50"));
    expect(within(await screen.findByRole("navigation", { name: "Páginas de leads" })).getByText("Página 1")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Novo"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?status=Novo&paginated=1&page=1&pageSize=50"));
    await vi.waitFor(() =>
      expect(within(screen.getByRole("navigation", { name: "Páginas de leads" })).getByRole("button", { name: "Próxima" })).toBeDisabled(),
    );
  });

  it("retorna à página anterior quando a página solicitada fica vazia", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const request = String(url);
      return ok({
        items: request.includes("page=2") ? [] : [lead()],
        page: request.includes("page=2") ? 2 : 1,
        pageSize: 25,
        hasMore: !request.includes("page=2"),
      });
    });
    render(<LeadsView />);
    const navigation = await screen.findByRole("navigation", { name: "Páginas de leads" });
    fireEvent.click(within(navigation).getByRole("button", { name: "Próxima" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/leads?paginated=1&page=1&pageSize=25",
      "/api/leads?paginated=1&page=2&pageSize=25",
      "/api/leads?paginated=1&page=1&pageSize=25",
    ]);
    await vi.waitFor(() =>
      expect(within(screen.getByRole("navigation", { name: "Páginas de leads" })).getByText("Página 1")).toBeInTheDocument(),
    );
  });

  it("mostra todos os status como texto na Grid e exige abrir o registro para edição", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        ok(
          LEAD_STATUSES.map((status, index) =>
            lead({ id: `lead-${index}`, status }),
          ),
        ),
      );
    render(<LeadsView />);
    const grid = await screen.findByRole("table", { name: "Leads" });
    expect(within(grid).queryByRole("combobox")).not.toBeInTheDocument();
    for (const status of LEAD_STATUSES) {
      const cell = within(grid).getByRole("cell", { name: status });
      expect(cell.tagName).toBe("SPAN");
      fireEvent.click(cell);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(within(grid).getAllByRole("link")).toHaveLength(12);
  });

  it("exibe cabeçalho único na Grid e valores em células, sem repetir os rótulos em cada Lead", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([lead(), lead({ id: "lead-2", company_name: "Empresa Beta" })]),
    );
    render(<LeadsView />);
    const grid = await screen.findByRole("table", { name: "Leads" });
    expect(
      within(grid)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      "Razão social",
      "Nome fantasia",
      "Contato",
      "Status",
      "Origem",
      "Atualizado em",
      "Proprietário",
    ]);
    const rows = within(grid).getAllByRole("row");
    expect(rows).toHaveLength(3);
    for (const row of rows.slice(1)) {
      expect(within(row).getAllByRole("cell")).toHaveLength(8);
      expect(within(row).queryByText("Razão social")).not.toBeInTheDocument();
      expect(within(row).queryByText("Nome fantasia")).not.toBeInTheDocument();
      expect(within(row).queryByText("Origem")).not.toBeInTheDocument();
      expect(within(row).queryByText("Atualizado em")).not.toBeInTheDocument();
      expect(within(row).queryByRole("combobox")).not.toBeInTheDocument();
      expect(
        within(row).getByRole("cell", { name: "Qualificando" }),
      ).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("separa razão social e nome fantasia em colunas clicáveis com rótulos próprios", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([lead()]));
    render(<LeadsView />);
    const company = await screen.findByRole("link", {
      name: "Abrir edição do lead Empresa Alfa Ltda.",
    });
    const trade = screen.getByRole("link", {
      name: "Abrir edição pelo nome fantasia Alfa",
    });
    expect(
      screen.getByRole("columnheader", { name: "Razão social" }),
    ).toBeInTheDocument();
    expect(company).toHaveTextContent("Empresa Alfa Ltda.");
    expect(
      screen.getByRole("columnheader", { name: "Nome fantasia" }),
    ).toBeInTheDocument();
    expect(trade).toHaveTextContent("Alfa");
    expect(company.parentElement).not.toBe(trade.parentElement);
    expect(company.parentElement?.parentElement).toBe(
      trade.parentElement?.parentElement,
    );
    for (const link of [company, trade]) {
      expect(link).toHaveAttribute("href", "/leads/lead-1/editar");
      link.focus();
      expect(link).toHaveFocus();
    }
  });

  it("indica nome fantasia ausente sem duplicar a razão social nessa coluna", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([lead({ trade_name: "" })]),
    );
    render(<LeadsView />);
    const trade = await screen.findByRole("link", {
      name: "Abrir edição pelo nome fantasia Empresa Alfa Ltda.",
    });
    expect(trade).toHaveTextContent("Não informado");
  });

  it("mantém filtros ao alternar e não altera status pelo Kanban", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok([lead({ status: "Novo" })]))
      .mockResolvedValueOnce(ok([lead({ status: "Novo" })]))
      .mockResolvedValueOnce(legacy([lead({ status: "Novo" })]));
    render(<LeadsView />);
    await screen.findByRole("table", { name: "Leads" });
    fireEvent.click(screen.getByLabelText("Novo"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(screen.getByRole("checkbox", { name: "Novo" })).toBeChecked();
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?status=Novo"),
    );
    await screen.findByText("Status: Novo");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kanban" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("inicia na Grid e alterna para seis colunas com agenda real, datas em São Paulo e sem último contato fictício", async () => {
    const rows = [
        lead({ id: "none", trade_name: "Sem data", status: "Novo" }),
        lead({
          id: "later",
          trade_name: "Depois",
          status: "Novo",
          meeting_at: "2026-12-12T01:00:00Z",
          next_activity_at: "2026-12-12T01:00:00Z",
        }),
        lead({
          id: "early",
          trade_name: "Antes",
          status: "Novo",
          next_activity_at: "2020-01-01T12:00:00Z",
        }),
    ];
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok(rows))
      .mockResolvedValueOnce(legacy(rows))
      .mockResolvedValueOnce(ok(rows));
    render(<LeadsView />);
    await screen.findByText("Sem data");
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByText("Não disponível")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const column = await screen.findByRole("region", { name: "Novo" });
    const board = screen.getByRole("region", { name: "Kanban de leads" });
    expect(within(board).getAllByRole("region")).toHaveLength(6);
    expect(
      within(board)
        .getAllByRole("region")
        .map((item) => item.getAttribute("aria-label")),
    ).toEqual([
      "Novo",
      "Em contato",
      "Qualificando",
      "Reunião agendada",
      "Qualificado",
      "Desqualificado",
    ]);
    expect(board).toHaveAttribute("tabindex", "0");
    board.focus();
    expect(board).toHaveFocus();
    expect(
      within(column)
        .getAllByRole("article")
        .map((card) => card.getAttribute("aria-label")),
    ).toEqual(["Antes", "Depois", "Sem data"]);
    const later = within(column).getByRole("article", { name: "Depois" });
    expect(later).toHaveTextContent("11/12/2026, 22:00");
    expect(later).toHaveTextContent("Último contatoNão registrado");
    expect(within(later).getAllByRole("link")).toHaveLength(1);
    const cardLink = within(later).getByRole("link", {
      name: "Abrir edição do lead Empresa Alfa Ltda.",
    });
    expect(cardLink).toHaveAttribute("href", "/leads/later/editar");
    expect(cardLink).toHaveClass("lead-row-link");
    expect(cardLink).not.toHaveAttribute("aria-hidden");
    expect(cardLink).not.toHaveAttribute("tabindex", "-1");
    expect(cardLink.querySelector("a")).toBeNull();
    expect(later.querySelector(".lead-card-company")).toHaveTextContent(
      "DepoisEmpresa Alfa Ltda.",
    );
    expect(later.querySelector(".lead-card-company a")).toBeNull();
    const onClick = vi.fn((event: MouseEvent) => event.preventDefault());
    cardLink.addEventListener("click", onClick);
    fireEvent.click(cardLink);
    expect(onClick).toHaveBeenCalledOnce();
    cardLink.focus();
    expect(cardLink).toHaveFocus();
    expect(fireEvent.keyDown(cardLink, { key: "Enter" })).toBe(true);
    expect(within(later).getByText("Status: Novo")).toBeInTheDocument();
    expect(within(later).queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Qualificado" }),
    ).toHaveTextContent("Nenhum lead neste status.");
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(
      screen.queryByRole("region", { name: "Novo" }),
    ).not.toBeInTheDocument();
  });

  it("mostra status terminais sem controle de edição no Kanban", async () => {
    const rows = [
        lead({ status: "Desqualificado", disqualification_reason: "Prazo" }),
        lead({
          id: "qualified",
          company_name: "Convertida",
          status: "Qualificado",
        }),
    ];
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok(rows))
      .mockResolvedValueOnce(legacy(rows));
    render(<LeadsView />);
    await screen.findByRole("table", { name: "Leads" });
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(await screen.findByText("Status: Desqualificado")).toBeInTheDocument();
    expect(screen.getByText("Status: Qualificado")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("exibe o cabeçalho com breadcrumb, eyebrow, título e subheading", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);

    const breadcrumb = screen.getByRole("navigation", {
      name: "Navegação estrutural",
    });
    expect(breadcrumb).toHaveTextContent("Meu espaço");
    expect(breadcrumb).toHaveTextContent("Leads");
    expect(screen.getByRole("link", { name: "Meu espaço" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByText("RELACIONAMENTO")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Leads" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Empresas em qualificação comercial antes de virarem clientes.",
      ),
    ).toBeInTheDocument();

    await screen.findByRole("heading", { name: "Nenhum lead cadastrado" });
  });

  it("exibe carregamento antes da primeira resposta", async () => {
    let resolve!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );

    render(<LeadsView />);

    expect(screen.getByRole("status")).toHaveTextContent("Carregando leads");
    expect(
      screen.queryByRole("heading", { name: "Nenhum lead cadastrado" }),
    ).not.toBeInTheDocument();

    resolve(ok([]));
    expect(
      await screen.findByRole("heading", { name: "Nenhum lead cadastrado" }),
    ).toBeInTheDocument();
  });

  it("renderiza as linhas com os dados retornados pela API", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([lead()]));
    render(<LeadsView />);

    const row = (await screen.findByText("Empresa Alfa Ltda.")).closest(
      ".contact-row",
    ) as HTMLElement;
    expect(within(row).getByText("Alfa")).toBeInTheDocument();
    expect(within(row).getByText("João Silva")).toBeInTheDocument();
    expect(within(row).getByText("joao@alfa.com")).toBeInTheDocument();
    expect(
      within(row).getByRole("cell", { name: "Qualificando" }),
    ).toBeInTheDocument();
    expect(within(row).getByText(/Site/)).toBeInTheDocument();
    expect(screen.getByText("1 lead(s) nesta página")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("mantém cada informação da Grid em uma célula rotulada, inclusive com nomes longos", async () => {
    const companyName = "Empresa de Tecnologia e Serviços Corporativos";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        lead({
          company_name: companyName,
          trade_name: "Marca Extensa de Teste",
        }),
      ]),
    );
    render(<LeadsView />);

    const row = (await screen.findByText(companyName)).closest(
      '[role="row"]',
    ) as HTMLElement;
    for (const [label, text] of [
      ["Razão social", companyName],
      ["Nome fantasia", "Marca Extensa de Teste"],
      ["Contato", "João Silva"],
      ["Status", "Qualificando"],
      ["Origem", "Site"],
      ["Proprietário", "Não disponível"],
    ]) {
      const cell = Array.from(row.querySelectorAll('[role="cell"]')).find(
        (element) => element.getAttribute("data-label") === label,
      );
      expect(cell, `célula ${label} ausente`).toBeDefined();
      expect(cell).toHaveTextContent(text);
    }
    expect(
      new Set(
        Array.from(row.querySelectorAll("[data-label]")).map((cell) =>
          cell.getAttribute("data-label"),
        ),
      ).size,
    ).toBe(7);
  });

  it("renderiza o avatar com iniciais da empresa e a data de atualização", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([lead()]));
    render(<LeadsView />);

    const row = (await screen.findByText("Empresa Alfa Ltda.")).closest(
      ".contact-row",
    ) as HTMLElement;
    const avatar = row.querySelector(".contact-list-avatar") as HTMLElement;
    expect(avatar.textContent).toBe("EA");

    const details = row.querySelector(".contact-list-details") as HTMLElement;
    expect(
      screen.getByRole("columnheader", { name: "Atualizado em" }),
    ).toBeInTheDocument();
    expect(details).toHaveTextContent(
      formatBrazilDateTime("2026-11-20T12:00:00.000Z"),
    );
  });

  it("separa o status dos metadados e remove o lápis redundante da Grid", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([lead()]));
    render(<LeadsView />);

    const row = (await screen.findByText("Empresa Alfa Ltda.")).closest(
      ".contact-row",
    ) as HTMLElement;
    expect(
      within(row).queryByRole("link", {
        name: "Editar lead Empresa Alfa Ltda.",
      }),
    ).not.toBeInTheDocument();
    const status = within(row).getByRole("cell", { name: "Qualificando" });
    expect(status.closest(".contact-list-details")).toBeNull();
    expect(status.parentElement).toBe(row);
  });

  it("oferece um link nativo na linha para editar o lead correspondente", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([lead(), lead({ id: "lead-2", company_name: "Empresa Beta Ltda." })]),
    );
    render(<LeadsView />);

    for (const [id, name] of [
      ["lead-1", "Empresa Alfa Ltda."],
      ["lead-2", "Empresa Beta Ltda."],
    ]) {
      const rowLink = await screen.findByRole("link", {
        name: `Abrir edição do lead ${name}`,
      });
      expect(rowLink).toHaveAttribute("href", `/leads/${id}/editar`);
      rowLink.focus();
      expect(rowLink).toHaveFocus();

      const row = rowLink.closest("article") as HTMLElement;
      const overlay = row.querySelector(".lead-row-link");
      expect(overlay).toHaveAttribute("href", `/leads/${id}/editar`);
      expect(overlay).toHaveAttribute("aria-hidden", "true");
      expect(overlay).toHaveAttribute("tabindex", "-1");
      expect(within(row).queryByRole("combobox")).not.toBeInTheDocument();
    }
  });

  it("exibe estado vazio sem filtro quando não há leads", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);

    const emptyState = (
      await screen.findByRole("heading", { name: "Nenhum lead cadastrado" })
    ).closest(".empty-state");
    expect(emptyState).not.toBeNull();
    expect(emptyState?.closest(".contact-list")).toBeNull();
    const pagination = screen.getByRole("navigation", { name: "Páginas de leads" });
    expect(within(pagination).getByRole("combobox", { name: "Leads por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeDisabled();
    expect(
      screen.getByText(
        "Quando você começar o cadastro, os leads em qualificação aparecerão aqui.",
      ),
    ).toBeInTheDocument();
  });

  it("exibe estado vazio com filtro ativo sem resultado", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);

    fireEvent.click(screen.getByLabelText("Novo"));

    expect(
      await screen.findByRole("heading", { name: "Nenhum lead encontrado" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Experimente ajustar a busca ou o filtro de status."),
    ).toBeInTheDocument();
  });

  it("exibe erro com role=alert quando a API falha", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Falha ao carregar leads."),
    );
    render(<LeadsView />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Falha ao carregar leads.");
    expect(alert).toHaveClass("form-error");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("monta a URL com search e status", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);
    await flush();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?paginated=1&page=1&pageSize=25");

    fireEvent.change(screen.getByLabelText("Buscar leads"), {
      target: { value: "alfa" },
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?search=alfa&paginated=1&page=1&pageSize=25");

    fireEvent.click(screen.getByLabelText("Novo"));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads?search=alfa&status=Novo&paginated=1&page=1&pageSize=25",
    );
  });

  it("o filtro de status dispara uma nova busca", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Desqualificado"));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads?status=Desqualificado&paginated=1&page=1&pageSize=25",
    );
  });

  it("permite marcar vários status e desmarcar", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);
    await flush();

    fireEvent.click(screen.getByLabelText("Novo"));
    fireEvent.click(screen.getByLabelText("Qualificando"));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads?status=Novo&status=Qualificando&paginated=1&page=1&pageSize=25",
    );
    expect(screen.getByLabelText("Novo")).toBeChecked();

    fireEvent.click(screen.getByLabelText("Novo"));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads?status=Qualificando&paginated=1&page=1&pageSize=25",
    );
    expect(screen.getByLabelText("Novo")).not.toBeChecked();
  });

  it("oferece a criação de lead no cabeçalho e no estado vazio", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    render(<LeadsView />);

    await screen.findByRole("heading", { name: "Nenhum lead cadastrado" });
    const links = screen.getAllByRole("link", {
      name: /novo lead|primeiro lead/i,
    });
    expect(links).toHaveLength(2);
    for (const link of links)
      expect(link).toHaveAttribute("href", "/leads/novo");
  });
});
