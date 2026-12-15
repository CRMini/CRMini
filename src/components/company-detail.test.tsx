import {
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
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={typeof src === "string" ? src : ""} alt={alt} />
  ),
}));

import CompanyDetail from "./company-detail";

function jsonResponse(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response;
}

function savedCompany(overrides: Record<string, unknown> = {}) {
  return {
    id: "client-1",
    company_name: "Aurora Tecnologia",
    trade_name: "Aurora",
    tax_id: "12345678000190",
    industry: "Tecnologia da Informação",
    website: "https://aurora.example.com",
    phone: "551133331000",
    email: "contato@aurora.example.com",
    postal_code: "04538132",
    street: "Av. Faria Lima",
    street_number: "3477",
    complement: "10º andar",
    city: "São Paulo",
    state: "SP",
    country: "Brasil",
    notes: "Empresa estratégica.",
    logo_path: null,
    is_active: true,
    contacts: [
      {
        id: "contact-1",
        full_name: "Ana Souza",
        job_title: "Diretora de Operações",
        email: "ana@aurora.example.com",
        phone: "5511999910001",
        mobile: null,
        birthday: "1987-08-04",
        linkedin_url: "https://www.linkedin.com/in/ana",
        is_primary: true,
        is_active: true,
      },
    ],
    ...overrides,
  };
}

function mockFetch(handler: () => Response) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.startsWith("/api/events")) return jsonResponse([]);
    if (url.startsWith("/api/tasks")) return jsonResponse([]);
    if (url.startsWith("/api/opportunities")) return jsonResponse([]);
    return handler();
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CompanyDetail", () => {
  it("mostra carregamento e depois resumo, contatos e histórico", async () => {
    mockFetch(() => jsonResponse(savedCompany()));

    render(<CompanyDetail id="client-1" />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Carregando empresa...",
    );

    expect(
      await screen.findByRole("heading", { name: "Aurora Tecnologia" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Histórico de Contato" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Nenhum evento registrado" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.getByText("Principal")).toBeInTheDocument();
    expect(screen.getByText("04/08/1987")).toBeInTheDocument();
    expect(screen.getByText("ana@aurora.example.com")).toBeInTheDocument();
    expect(screen.getByText("Empresa estratégica.")).toBeInTheDocument();
    expect(screen.getByText("12.345.678/0001-90")).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: "Editar empresa" }),
    ).toHaveAttribute("href", "/empresas/client-1/editar");
    fireEvent.click(screen.getByRole("tab", { name: "Dados da empresa" }));
    expect(
      screen.getByRole("link", { name: "Editar contatos" }),
    ).toHaveAttribute("href", "/empresas/client-1/editar");
  });

  it("mostra uma aba por vez, preserva os dados e permite navegação por teclado", async () => {
    mockFetch(() => jsonResponse(savedCompany()));
    const { rerender } = render(<CompanyDetail id="client-1" />);
    await screen.findByRole("heading", { name: "Aurora Tecnologia" });

    const history = screen.getByRole("tab", { name: "Histórico de Contato" });
    const tasks = screen.getByRole("tab", { name: "Tarefas" });
    const company = screen.getByRole("tab", { name: "Dados da empresa" });
    expect(
      within(
        screen.getByRole("tablist", { name: "Seções da empresa" }),
      ).getAllByRole("tab"),
    ).toHaveLength(3);
    const historyPanel = document.getElementById(
      history.getAttribute("aria-controls")!,
    );
    const tasksPanel = document.getElementById(
      tasks.getAttribute("aria-controls")!,
    );
    const companyPanel = document.getElementById(
      company.getAttribute("aria-controls")!,
    );
    expect(historyPanel).toHaveAttribute("aria-labelledby", history.id);
    expect(tasksPanel).toHaveAttribute("aria-labelledby", tasks.id);
    expect(companyPanel).toHaveAttribute("aria-labelledby", company.id);
    expect(history).toHaveAttribute("aria-selected", "true");
    expect(historyPanel).not.toHaveAttribute("hidden");
    expect(tasksPanel).toHaveAttribute("hidden");
    expect(companyPanel).toHaveAttribute("hidden");

    fireEvent.keyDown(history, { key: "ArrowRight" });
    expect(tasks).toHaveFocus();
    expect(tasks).toHaveAttribute("aria-selected", "true");
    expect(tasks).toHaveAttribute("tabindex", "0");
    expect(history).toHaveAttribute("tabindex", "-1");
    expect(tasksPanel).not.toHaveAttribute("hidden");
    expect(historyPanel).toHaveAttribute("hidden");
    fireEvent.keyDown(tasks, { key: "End" });
    expect(company).toHaveFocus();
    expect(companyPanel).not.toHaveAttribute("hidden");
    expect(within(companyPanel!).getByText("Ana Souza")).toBeInTheDocument();
    expect(
      within(companyPanel!).getByText("Empresa estratégica."),
    ).toBeInTheDocument();
    fireEvent.keyDown(company, { key: "ArrowRight" });
    expect(history).toHaveFocus();
    fireEvent.click(company);
    expect(company).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(company, { key: "Home" });
    expect(history).toHaveFocus();

    fireEvent.click(company);
    rerender(<CompanyDetail id="client-2" />);
    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: "Histórico de Contato" }),
      ).toHaveAttribute("aria-selected", "true"),
    );
  });

  it("mantém o registro de eventos no histórico e o agendamento na aba Tarefas", async () => {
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
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/tasks?company_id=client-1")
          return jsonResponse([
            {
              id: "t1",
              subject: "Ligar para a empresa",
              contact_type: "Ligar",
              description: "Confirmar interesse",
              responsible: "Pessoa responsável",
              duration_minutes: 15,
              status: "Agendada",
              display_status: "Atrasada",
              scheduled_at: "2026-12-14T02:30:00.000Z",
              updated_at: "2026-12-13T14:00:00.000Z",
              context: { type: "company", id: "client-1" },
              context_name: "Aurora Tecnologia",
              contact_name: "Contato fictício",
              contact_description: "Contato do setor comercial",
            },
            {
              id: "t2",
              subject: "Tarefa do lead convertido",
              contact_type: "Tarefa",
              status: "Cancelada",
              display_status: "Cancelada",
              scheduled_at: "2026-12-13T13:00:00.000Z",
              updated_at: "2026-12-13T13:30:00.000Z",
              context: { type: "lead", id: "lead-1" },
              context_name: "Lead fictício",
            },
            {
              id: "t3",
              subject: "Enviar material",
              contact_type: "WhatsApp",
              status: "Concluída",
              scheduled_at: "2026-12-12T12:00:00.000Z",
              context: { type: "contact", id: "contact-1" },
              context_name: "Outro contato fictício",
              contact_name: "Outro contato fictício",
            },
            {
              id: "t4",
              subject: "Avaliar proposta",
              contact_type: "Tarefa",
              status: "Concluída",
              scheduled_at: "2026-12-12T11:00:00.000Z",
              context: { type: "opportunity", id: "opp-1" },
              context_name: "Projeto fictício",
            },
          ]);
        if (url === "/api/events" && init?.method === "POST")
          return jsonResponse({ id: "event-1" });
        if (url.startsWith("/api/events")) return jsonResponse([]);
        if (url.startsWith("/api/opportunities")) return jsonResponse([]);
        return jsonResponse(savedCompany());
      });
    render(<CompanyDetail id="client-1" />);
    const history = within(
      await screen.findByRole("tabpanel", { name: "Histórico de Contato" }),
    );
    expect(
      history.queryByRole("button", { name: "Tarefas" }),
    ).not.toBeInTheDocument();
    expect(
      history.queryByRole("link", { name: "Tarefas" }),
    ).not.toBeInTheDocument();
    expect(
      history.queryByRole("link", { name: "＋ Nova tarefa" }),
    ).not.toBeInTheDocument();
    fireEvent.change(history.getByLabelText("Filtrar por tipo"), {
      target: { value: "reuniao" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/events?company_id=client-1&type=reuniao",
    );
    fireEvent.click(
      history.getByRole("button", { name: "＋ Registrar evento" }),
    );
    const title = history.getByRole("textbox", { name: "Título *" });
    fireEvent.change(title, { target: { value: "Reunião de retorno" } });
    fireEvent.click(history.getByRole("button", { name: "Registrar evento" }));
    await waitFor(() => expect(title).toHaveValue(""));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/events",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("Reunião de retorno"),
      }),
    );

    fireEvent.click(screen.getByRole("tab", { name: "Tarefas" }));
    const grid = within(await screen.findByRole("table", { name: /Tarefas da empresa por atualização/ }));
    expect(grid.getAllByRole("columnheader").map((header) => header.textContent))
      .toEqual(["Tarefa", "Contexto", "Data e hora", "Status", "Ações"]);
    const [, firstRow, leadRow, contactRow, opportunityRow] = grid.getAllByRole("row");
    const [taskCell, contextCell, dateCell, statusCell, actionsCell] = within(firstRow).getAllByRole("cell");
    expect(taskCell).toHaveTextContent("Ligar para a empresa");
    expect(taskCell).toHaveTextContent("Ligar · 15 min");
    expect(taskCell).toHaveTextContent("Confirmar interesse");
    expect(taskCell).toHaveTextContent("Responsável: Pessoa responsável");
    expect(contextCell).toHaveTextContent("Aurora Tecnologia");
    expect(contextCell).toHaveTextContent("Contato fictício");
    expect(contextCell).toHaveTextContent("Contato do setor comercial");
    expect(dateCell).toHaveTextContent("13/12/2026, 23:30");
    expect(statusCell).toHaveTextContent("Atrasada");
    expect(
      within(actionsCell).getByRole("link", { name: "Editar tarefa Ligar para a empresa" }),
    ).toHaveAttribute("href", "/tarefas/t1/editar");
    expect(leadRow).toHaveTextContent("Tarefa do lead convertido");
    expect(within(leadRow).getByText("Lead")).toBeVisible();
    expect(within(leadRow).queryByRole("link")).not.toBeInTheDocument();
    expect(within(contactRow).getAllByText("Outro contato fictício")).toHaveLength(1);
    expect(within(opportunityRow).getByText("Oportunidade")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Filtrar por tipo de vínculo"), { target: { value: "lead" } });
    fireEvent.change(screen.getByLabelText("Filtrar por registro vinculado"), { target: { value: "lead-1" } });
    expect(grid.getByText("Tarefa do lead convertido")).toBeVisible();
    expect(grid.queryByText("Ligar para a empresa")).not.toBeInTheDocument();
    expect(screen.getByText("1 tarefa(s)")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tasks?company_id=client-1",
      expect.any(Object),
    );
    const create = screen.getByRole("button", { name: "Criar Tarefa" });
    create.click();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Empresa")).toHaveValue("Aurora Tecnologia");
  });

  it("mostra o estado vazio e mantém os filtros disponíveis quando o vínculo não tem tarefas", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/companies/client-1") return jsonResponse(savedCompany());
      if (url === "/api/tasks?company_id=client-1") {
        return jsonResponse([{
          id: "task-1",
          subject: "Confirmar agendamento",
          contact_type: "Ligar",
          status: "Agendada",
          scheduled_at: "2026-12-14T12:00:00.000Z",
          context: { type: "company", id: "client-1" },
          context_name: "Aurora Tecnologia",
        }]);
      }
      return jsonResponse([]);
    });

    render(<CompanyDetail id="client-1" />);
    fireEvent.click(await screen.findByRole("tab", { name: "Tarefas" }));
    const panel = within(screen.getByRole("tabpanel", { name: "Tarefas" }));
    expect(await panel.findByText("Confirmar agendamento")).toBeVisible();

    const typeFilter = panel.getByLabelText("Filtrar por tipo de vínculo");
    fireEvent.change(typeFilter, { target: { value: "opportunity" } });
    expect(panel.getByRole("heading", { name: "Nenhuma tarefa corresponde aos filtros." })).toBeVisible();
    expect(panel.getByText("0 tarefa(s)")).toBeVisible();
    expect(panel.queryByRole("table")).not.toBeInTheDocument();

    fireEvent.change(typeFilter, { target: { value: "" } });
    expect(panel.getByText("Confirmar agendamento")).toBeVisible();
    expect(panel.getByText("1 tarefa(s)")).toBeVisible();
  });

  it("mostra o erro retornado pela API", async () => {
    mockFetch(() => jsonResponse({ error: "Empresa não encontrada." }, false));

    render(<CompanyDetail id="client-1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Empresa não encontrada.",
    );
  });

  it("sinaliza empresa desativada", async () => {
    mockFetch(() => jsonResponse(savedCompany({ is_active: false })));

    render(<CompanyDetail id="client-1" />);

    expect(await screen.findByText("Desativado")).toBeInTheDocument();
  });

  it("mostra mensagem quando não há contatos ativos", async () => {
    mockFetch(() => jsonResponse(savedCompany({ contacts: [] })));

    render(<CompanyDetail id="client-1" />);

    expect(
      await screen.findByText("Nenhum contato ativo cadastrado."),
    ).toBeInTheDocument();
  });
});
