import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import OpportunityDetail from "./opportunity-detail";

function jsonResponse(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response;
}

function opportunity(overrides: Record<string, unknown> = {}) {
  return {
    id: "opp-1",
    name: "Projeto Aurora",
    company_id: "client-1",
    contact_id: "contact-1",
    company_name: "Aurora Tecnologia",
    contact_name: "Ana Souza",
    status: "Proposta",
    loss_reason: null,
    value: "48000.50",
    currency: "BRL",
    service_type: "Implantação",
    technology: "Next.js",
    recurring_revenue: 1,
    resources: "Equipe de 3 pessoas",
    budget: "55000",
    budget_currency: "BRL",
    notes: "Empresa pediu proposta revisada.",
    customer_need: "Integrar o ERP ao CRM",
    offered_solution: "API intermediária",
    project_hours: "320",
    opened_at: "2026-10-01",
    expected_close_at: "2026-12-15",
    ...overrides,
  };
}

function mockFetch(handler: () => Response) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/opportunities/opp-1") return handler();
    return jsonResponse([]);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

describe("OpportunityDetail", () => {
  it("mostra carregamento e depois os dados da oportunidade e o histórico", async () => {
    mockFetch(() => jsonResponse(opportunity()));

    render(<OpportunityDetail id="opp-1" />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Carregando oportunidade...",
    );

    expect(
      await screen.findByRole("heading", { name: "Projeto Aurora" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Aurora Tecnologia · Ana Souza"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Proposta", { selector: ".opportunity-status-badge" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Dados da oportunidade" }));
    expect(screen.getByText("BRL 48.000,50")).toBeInTheDocument();
    expect(screen.getByText("BRL 55.000,00")).toBeInTheDocument();
    expect(screen.getByText("320 h")).toBeInTheDocument();
    expect(screen.getByText("Receita recorrente").parentElement).toHaveTextContent("Sim");
    expect(screen.getByText("01/10/2026")).toBeInTheDocument();
    expect(screen.getByText("15/12/2026")).toBeInTheDocument();
    expect(screen.getByText("Integrar o ERP ao CRM")).toBeInTheDocument();
    expect(screen.getByText("API intermediária")).toBeInTheDocument();
    expect(screen.getByText("Equipe de 3 pessoas")).toBeInTheDocument();
    expect(
      screen.getByText("Empresa pediu proposta revisada."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Histórico" }));
    expect(screen.getByRole("heading", { name: "Histórico" })).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Nenhum evento registrado" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Voltar" })).toHaveAttribute(
      "href",
      "/oportunidades",
    );
    expect(
      screen.getByRole("link", { name: "Editar oportunidade" }),
    ).toHaveAttribute("href", "/oportunidades/opp-1/editar");

    fireEvent.click(
      screen.getByRole("button", { name: "＋ Registrar evento" }),
    );
    expect(screen.queryByLabelText("Oportunidade")).not.toBeInTheDocument();
  });

  it("alternates tabs with keyboard, keeps panels labeled and shows only linked tasks", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/opportunities/opp-1") return jsonResponse(opportunity());
      if (String(input) === "/api/tasks?opportunity_id=opp-1") return jsonResponse([{
        id: "task-1",
        subject: "Revisar proposta",
        contact_type: "Reunião",
        duration_minutes: 30,
        description: "Conferir condições",
        status: "Agendada",
        display_status: "Atrasada",
        scheduled_at: "2026-12-14T12:00:00.000Z",
        updated_at: "2026-12-14T11:00:00.000Z",
        context: { type: "opportunity", id: "opp-1" },
        context_name: "Projeto Aurora",
        contact_name: "Contato fictício",
        contact_description: "Contato técnico",
      }, {
        id: "task-2",
        subject: "Retornar sobre condições",
        contact_type: "Ligar",
        status: "Concluída",
        scheduled_at: "2026-12-14T09:00:00.000Z",
        updated_at: "2026-12-14T10:00:00.000Z",
        context: { type: "opportunity", id: "opp-1" },
        context_name: "Projeto Aurora",
      }]);
      return jsonResponse([]);
    });
    render(<OpportunityDetail id="opp-1" />);
    await screen.findByRole("heading", { name: "Projeto Aurora" });
    const history = screen.getByRole("tab", { name: "Histórico" });
    const tasks = screen.getByRole("tab", { name: "Tarefas" });
    const details = screen.getByRole("tab", { name: "Dados da oportunidade" });
    expect(within(screen.getByRole("tablist", { name: "Seções da oportunidade" })).getAllByRole("tab")).toHaveLength(3);
    const historyPanel = document.getElementById(history.getAttribute("aria-controls")!);
    const tasksPanel = document.getElementById(tasks.getAttribute("aria-controls")!);
    const detailsPanel = document.getElementById(details.getAttribute("aria-controls")!);
    for (const [tab, panel] of [[history, historyPanel], [tasks, tasksPanel], [details, detailsPanel]] as const) {
      expect(panel).toHaveAttribute("aria-labelledby", tab.id);
    }
    expect(historyPanel).not.toHaveAttribute("hidden");
    expect(tasksPanel).toHaveAttribute("hidden");
    expect(detailsPanel).toHaveAttribute("hidden");
    expect(
      within(historyPanel!).queryByRole("button", { name: "Tarefas" }),
    ).not.toBeInTheDocument();
    expect(
      within(historyPanel!).queryByRole("link", { name: "Tarefas" }),
    ).not.toBeInTheDocument();
    expect(within(historyPanel!).queryByText("Acompanhamentos pendentes vinculados a este registro.")).not.toBeInTheDocument();
    expect(within(historyPanel!).queryByRole("link", { name: "＋ Nova tarefa" })).not.toBeInTheDocument();
    fireEvent.keyDown(history, { key: "ArrowRight" });
    expect(tasks).toHaveFocus();
    expect(tasks).toHaveAttribute("aria-selected", "true");
    expect(tasks).toHaveAttribute("tabindex", "0");
    expect(history).toHaveAttribute("tabindex", "-1");
    expect(historyPanel).toHaveAttribute("hidden");
    expect(tasksPanel).not.toHaveAttribute("hidden");
    const grid = within(await within(tasksPanel!).findByRole("table", { name: /Tarefas da oportunidade por atualização/ }));
    expect(grid.getAllByRole("columnheader").map((header) => header.textContent))
      .toEqual(["Tarefa", "Contexto", "Data e hora", "Status", "Ações"]);
    const [, firstRow, secondRow] = grid.getAllByRole("row");
    const [taskCell, contextCell, dateCell, statusCell, actionsCell] = within(firstRow).getAllByRole("cell");
    expect(taskCell).toHaveTextContent("Revisar proposta");
    expect(taskCell).toHaveTextContent("Reunião · 30 min");
    expect(taskCell).toHaveTextContent("Conferir condições");
    expect(contextCell).toHaveTextContent("Projeto Aurora");
    expect(contextCell).toHaveTextContent("Contato fictício");
    expect(contextCell).toHaveTextContent("Contato técnico");
    expect(within(contextCell).getByText("Oportunidade")).toBeVisible();
    expect(dateCell).toHaveTextContent("14/12/2026, 09:00");
    expect(statusCell).toHaveTextContent("Atrasada");
    expect(secondRow).toHaveTextContent("Retornar sobre condições");
    expect(within(secondRow).queryByRole("button")).not.toBeInTheDocument();
    expect(within(tasksPanel!).getByRole("heading", { name: "Tarefas" })).toBeInTheDocument();
    expect(within(actionsCell).getByRole("link", { name: "Editar tarefa Revisar proposta" }))
      .toHaveAttribute("href", "/tarefas/task-1/editar");
    expect(within(actionsCell).getByRole("button", { name: "Cancelar tarefa Revisar proposta" })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks?opportunity_id=opp-1", expect.any(Object));
    fireEvent.keyDown(tasks, { key: "End" });
    expect(details).toHaveFocus();
    expect(detailsPanel).not.toHaveAttribute("hidden");
    expect(tasksPanel).toHaveAttribute("hidden");
    expect(within(detailsPanel!).getByText("Integrar o ERP ao CRM")).toBeInTheDocument();
    expect(within(detailsPanel!).queryByText("Acompanhamentos pendentes vinculados a este registro.")).not.toBeInTheDocument();
    expect(within(detailsPanel!).queryByRole("link", { name: "＋ Nova tarefa" })).not.toBeInTheDocument();
    fireEvent.keyDown(details, { key: "ArrowRight" });
    expect(history).toHaveFocus();
    fireEvent.keyDown(history, { key: "ArrowLeft" });
    expect(details).toHaveFocus();
    fireEvent.keyDown(details, { key: "Home" });
    expect(history).toHaveFocus();
  });

  it("shows task loading failure and retries without hiding the history tab", async () => {
    let attempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/opportunities/opp-1") return jsonResponse(opportunity());
      if (String(input) === "/api/tasks?opportunity_id=opp-1") {
        attempts++;
        return attempts === 1 ? jsonResponse({ error: "Falha" }, false) : jsonResponse([]);
      }
      return jsonResponse([]);
    });
    render(<OpportunityDetail id="opp-1" />);
    await screen.findByRole("heading", { name: "Projeto Aurora" });
    fireEvent.click(screen.getByRole("tab", { name: "Tarefas" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar as tarefas.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("heading", { name: "Nenhuma tarefa vinculada." })).toBeVisible();
    expect(screen.getByRole("button", { name: "Criar Tarefa" })).toBeEnabled();
    fireEvent.click(screen.getByRole("tab", { name: "Histórico" }));
    expect(await screen.findByRole("heading", { name: "Nenhum evento registrado" })).toBeInTheDocument();
  });

  it("creates a task in opportunity context and refreshes the linked task list", async () => {
    let taskLoads = 0;
    let postedBody: Record<string, unknown> | undefined;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/opportunities/opp-1") return jsonResponse(opportunity());
      if (url === "/api/tasks?opportunity_id=opp-1") {
        taskLoads++;
        return jsonResponse(taskLoads === 1 ? [] : [{
          id: "task-new",
          subject: "Validar escopo",
          contact_type: "Tarefa",
          status: "Agendada",
          display_status: "Agendada",
          scheduled_at: "2026-12-14T12:00:00.000Z",
          context: { type: "opportunity", id: "opp-1" },
        }]);
      }
      if (url === "/api/tasks" && init?.method === "POST") {
        postedBody = JSON.parse(String(init.body));
        return jsonResponse({ id: "task-new" }, true);
      }
      return jsonResponse([]);
    });

    render(<OpportunityDetail id="opp-1" />);
    await screen.findByRole("heading", { name: "Projeto Aurora" });
    fireEvent.click(screen.getByRole("tab", { name: "Tarefas" }));
    await screen.findByText("Nenhuma tarefa vinculada.");
    fireEvent.click(screen.getByRole("button", { name: "Criar Tarefa" }));
    expect(screen.getByLabelText("Empresa")).toHaveAttribute("readonly");

    fireEvent.change(screen.getByLabelText("Assunto *"), { target: { value: "Validar escopo" } });
    fireEvent.change(screen.getByLabelText("Data e hora da interação (São Paulo) *"), { target: { value: "2026-12-20T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await screen.findByText("Validar escopo");
    expect(postedBody?.context).toEqual({ type: "opportunity", id: "opp-1" });
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === "/api/tasks?opportunity_id=opp-1")).toHaveLength(2);
  });

  it("mostra o motivo da perda no status", async () => {
    mockFetch(() =>
      jsonResponse(opportunity({ status: "Perdida", loss_reason: "Preço" })),
    );

    render(<OpportunityDetail id="opp-1" />);

    expect(
      await screen.findByText("Perdida — Preço", {
        selector: ".opportunity-status-badge",
      }),
    ).toBeInTheDocument();
  });

  it("mostra o erro retornado pela API", async () => {
    mockFetch(() =>
      jsonResponse({ error: "Oportunidade não encontrada." }, false),
    );

    render(<OpportunityDetail id="opp-1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Oportunidade não encontrada.",
    );
  });
});
