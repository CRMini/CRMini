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

  it("mantém filtros ao alternar e remove o card após desqualificação bem-sucedida", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok([lead({ status: "Novo" })]))
      .mockResolvedValueOnce(ok([lead({ status: "Novo" })]))
      .mockResolvedValueOnce(ok({ status: "Desqualificado" }))
      .mockResolvedValueOnce(ok([]));
    render(<LeadsView />);
    await screen.findByRole("table", { name: "Leads" });
    fireEvent.click(screen.getByLabelText("Novo"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(screen.getByRole("checkbox", { name: "Novo" })).toBeChecked();
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "Desqualificado" },
    });
    fireEvent.change(screen.getByLabelText("Motivo da desqualificação *"), {
      target: { value: "Prazo" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar desqualificação" }),
    );
    await screen.findByRole("heading", { name: "Nenhum lead encontrado" });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?status=Novo");
    expect(screen.getByRole("button", { name: "Kanban" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("inicia na Grid e alterna para seis colunas com agenda real, datas em São Paulo e sem último contato fictício", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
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
      ]),
    );
    render(<LeadsView />);
    await screen.findByText("Sem data");
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByText("Não disponível")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const column = screen.getByRole("region", { name: "Novo" });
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
    expect(
      screen.getByRole("region", { name: "Qualificado" }),
    ).toHaveTextContent("Nenhum lead neste status.");
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(
      screen.queryByRole("region", { name: "Novo" }),
    ).not.toBeInTheDocument();
  });

  it("atualiza o status com payload parcial e recarrega os filtros atuais", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok([lead({ status: "Novo" })]))
      .mockResolvedValueOnce(ok({ status: "Em contato" }))
      .mockResolvedValueOnce(ok([lead({ status: "Em contato" })]));
    render(<LeadsView />);
    await screen.findByRole("table", { name: "Leads" });
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "Em contato" } });
    await vi.waitFor(() =>
      expect(screen.getByRole("combobox")).toHaveValue("Em contato"),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/leads/lead-1",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ status: "Em contato" }),
      }),
    );
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads");
  });

  it("mantém status anterior e exibe erro junto ao controle quando há conflito", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok([lead({ status: "Novo" })]))
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          error: "O status do lead mudou. Atualize e tente novamente.",
        }),
      } as Response);
    render(<LeadsView />);
    await screen.findByRole("table", { name: "Leads" });
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "Em contato" } });
    expect(await screen.findByRole("alert")).toHaveClass("form-field-error");
    expect(select).toHaveValue("Novo");
    expect(select).toHaveAttribute("aria-invalid", "true");
  });

  it.each(["Qualificado", "Desqualificado"])(
    "solicitar %s abre diálogo sem persistir; cancelar restaura status e foco",
    async (target) => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(ok([lead({ status: "Novo" })]));
      render(<LeadsView />);
      await screen.findByRole("table", { name: "Leads" });
      fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
      const select = await screen.findByRole("combobox");
      select.focus();
      fireEvent.change(select, { target: { value: target } });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(select).toHaveValue("Novo");
      expect(fetchMock).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      const dialog = document.querySelector("dialog")!;
      expect(dialog).toBeInTheDocument();
      expect(dialog).not.toHaveAttribute("open");
      fireEvent.transitionEnd(dialog, { propertyName: "opacity" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dialog).not.toBeInTheDocument();
      expect(select).toHaveValue("Novo");
      expect(select).toHaveFocus();
    },
  );

  it("permite converter Desqualificado sem alterar o motivo ao cancelar, e bloqueia Qualificado terminal", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok([
        lead({ status: "Desqualificado", disqualification_reason: "Prazo" }),
        lead({
          id: "qualified",
          company_name: "Convertida",
          status: "Qualificado",
        }),
      ]),
    );
    render(<LeadsView />);
    await screen.findByRole("table", { name: "Leads" });
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const select = await screen.findByRole("combobox", {
      name: "Status do lead Empresa Alfa Ltda.",
    });
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Desqualificado", "Qualificado"]);
    expect(
      screen.getByRole("combobox", { name: "Status do lead Convertida" }),
    ).toBeDisabled();
    fireEvent.change(select, { target: { value: "Qualificado" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(select).toHaveValue("Desqualificado");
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
    expect(screen.getByText("1 lead(s)")).toBeInTheDocument();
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
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads");

    fireEvent.change(screen.getByLabelText("Buscar leads"), {
      target: { value: "alfa" },
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/leads?search=alfa");

    fireEvent.click(screen.getByLabelText("Novo"));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads?search=alfa&status=Novo",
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
      "/api/leads?status=Desqualificado",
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
      "/api/leads?status=Novo&status=Qualificando",
    );
    expect(screen.getByLabelText("Novo")).toBeChecked();

    fireEvent.click(screen.getByLabelText("Novo"));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads?status=Qualificando",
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
