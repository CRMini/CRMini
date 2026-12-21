import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn() },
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
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import TasksView from "./tasks-view";

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body } as Response;
}

const references = {
  "/api/companies?compact=1": [
    { id: "company-1", company_name: "Empresa Fictícia", is_active: true },
    { id: "company-inactive", company_name: "Empresa Inativa", is_active: false },
  ],
  "/api/contacts": [
    { id: "contact-1", full_name: "Contato Fictício", company_id: "company-1" },
    { id: "contact-2", full_name: "Outro Contato", company_id: "company-2" },
  ],
  "/api/opportunities": [{ id: "opportunity-1", name: "Oportunidade Fictícia" }],
  "/api/leads": [{ id: "lead-1", name: "Lead Fictício" }],
};

function mockReferenceFetch() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url in references)
      return jsonResponse(references[url as keyof typeof references]);
    return jsonResponse({ id: "task-created" }, true, 201);
  });
}

function mockTasksFetch(tasks: unknown[]) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input).startsWith("/api/tasks/references"))
      return jsonResponse(tasks.map((row) => {
        const item = row as ReturnType<typeof task>;
        return { type: item.context.type, id: item.context.id, label: item.context_name };
      }));
    if (init?.method === "PATCH") return jsonResponse({ id: "task-1" });
    const params = new URL(String(input), "http://localhost").searchParams;
    const matches = tasks.filter((row) => {
      const item = row as ReturnType<typeof task>;
      return (!params.get("status") || (item.display_status ?? item.status) === params.get("status")) &&
        (!params.get("contact_type") || item.contact_type === params.get("contact_type")) &&
        (!params.get("context_type") || item.context.type === params.get("context_type")) &&
        (!params.get("context_id") || item.context.id === params.get("context_id"));
    });
    return jsonResponse({ items: matches, page: 1, pageSize: 25, hasMore: false });
  });
}

function fillRequiredTaskFields() {
  fireEvent.change(screen.getByRole("textbox", { name: "Assunto *" }), {
    target: { value: "  Retornar sobre a proposta  " },
  });
  fireEvent.change(screen.getByLabelText("Data e hora *"), {
    target: { value: "2026-10-14T10:30" },
  });
  fireEvent.change(screen.getByLabelText("Empresa *"), {
    target: { value: "company-1" },
  });
}

function newTaskBody(fetchMock: ReturnType<typeof vi.spyOn>) {
  const call = fetchMock.mock.calls.find(
    ([input, init]) => String(input) === "/api/tasks" && init?.method === "POST",
  );
  expect(call).toBeDefined();
  return JSON.parse(String(call?.[1]?.body));
}

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    contact_type: "Reunião",
    subject: "Revisar proposta",
    description: "Alinhar próximos passos",
    scheduled_at: "2026-10-14T13:30:00.000Z",
    duration_minutes: 30,
    status: "Agendada",
    context: { type: "company", id: "company-1" },
    context_name: "Empresa Fictícia",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  sessionStorage.clear();
  vi.restoreAllMocks();
  router.push.mockReset();
  router.refresh.mockReset();
});

describe("TasksView — lista de tarefas", () => {
  it("cancela consulta obsoleta ao trocar filtro sem exibir erro de cancelamento", async () => {
    let pendingSignal!: AbortSignal;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      if (String(input).startsWith("/api/tasks/references")) return Promise.resolve(jsonResponse([]));
      const params = new URL(String(input), "http://localhost").searchParams;
      if (!params.get("status")) {
        pendingSignal = init!.signal!;
        return new Promise((_, reject) => {
          pendingSignal.addEventListener("abort", () => reject(new DOMException("Cancelada", "AbortError")));
        });
      }
      return Promise.resolve(jsonResponse({ items: [task({ status: "Concluída" })], page: 1, pageSize: 25, hasMore: false }));
    });
    render(<TasksView />);
    await waitFor(() => expect(pendingSignal).toBeDefined());
    fireEvent.change(screen.getByLabelText("Filtrar por status"), { target: { value: "Concluída" } });
    expect(await screen.findByText("Revisar proposta")).toBeInTheDocument();
    expect(pendingSignal.aborted).toBe(true);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith("/api/tasks?"))).toHaveLength(2);
  });

  it("cancela opções obsoletas ao alterar o dia e consulta só opções do dia novo", async () => {
    let oldSignal!: AbortSignal;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url === "/api/tasks/references") {
        oldSignal = init!.signal!;
        return new Promise((_, reject) => {
          oldSignal.addEventListener("abort", () => reject(new DOMException("Cancelada", "AbortError")));
        });
      }
      if (url.startsWith("/api/tasks/references?"))
        return Promise.resolve(jsonResponse([{ type: "lead", id: "lead-new", label: "Lead do dia" }]));
      return Promise.resolve(jsonResponse({ items: [], page: 1, pageSize: 25, hasMore: false }));
    });
    render(<TasksView />);
    await waitFor(() => expect(oldSignal).toBeDefined());
    fireEvent.change(screen.getByLabelText("Filtrar tarefas por dia"), { target: { value: "2026-10-12" } });
    await waitFor(() => expect(oldSignal.aborted).toBe(true));
    fireEvent.change(screen.getByLabelText("Filtrar por tipo de vínculo"), { target: { value: "lead" } });
    expect(await screen.findByRole("option", { name: "Lead do dia" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "/api/tasks/references?date=2026-10-12")).toBe(true);
  });
  it("navega por páginas no servidor, preserva opções fora da página e reseta ao filtrar", async () => {
    const all = Array.from({ length: 27 }, (_, index) => task({
      id: `t-${index}`,
      subject: `Tarefa ${index}`,
      context: { type: index === 26 ? "lead" : "company", id: index === 26 ? "lead-26" : "company-1" },
      context_name: index === 26 ? "Lead oculto na primeira página" : "Empresa Fictícia",
      status: index === 26 ? "Concluída" : "Agendada",
      display_status: index === 26 ? "Concluída" : "Agendada",
    }));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).startsWith("/api/tasks/references"))
        return jsonResponse([
          { type: "company", id: "company-1", label: "Empresa Fictícia" },
          { type: "lead", id: "lead-26", label: "Lead oculto na primeira página" },
        ]);
      const params = new URL(String(input), "http://localhost").searchParams;
      const matching = all.filter((item) =>
        (!params.get("status") || item.status === params.get("status")) &&
        (!params.get("context_type") || item.context.type === params.get("context_type")) &&
        (!params.get("context_id") || item.context.id === params.get("context_id")));
      const page = Number(params.get("page"));
      const pageSize = Number(params.get("pageSize"));
      return jsonResponse({
        items: matching.slice((page - 1) * pageSize, page * pageSize),
        page, pageSize, hasMore: matching.length > page * pageSize,
      });
    });
    render(<TasksView />);
    expect(await screen.findByText("Tarefa 0")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de tarefas" });
    expect(within(pagination).getByRole("combobox", { name: "Tarefas por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeEnabled();
    expect(screen.queryByText("Tarefa 26")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Tarefa 26")).toBeInTheDocument();
    expect(screen.getByText("Página 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Filtrar por tipo de vínculo"), { target: { value: "lead" } });
    await waitFor(() => {
      expect(screen.getByText("Página 1")).toBeInTheDocument();
      expect(screen.getByLabelText("Filtrar por registro vinculado")).toHaveValue("");
      expect(screen.getByRole("option", { name: "Lead oculto na primeira página" })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Filtrar por registro vinculado"), { target: { value: "lead-26" } });
    await waitFor(() => {
      expect(screen.getByText("Tarefa 26")).toBeInTheDocument();
      expect(fetchMock.mock.calls.some(([input]) => {
        const params = new URL(String(input), "http://localhost").searchParams;
        return params.get("context_id") === "lead-26" && params.get("page") === "1";
      })).toBe(true);
    });
    fireEvent.change(screen.getByLabelText("Tarefas por página"), { target: { value: "50" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => {
      const params = new URL(String(input), "http://localhost").searchParams;
      return params.get("context_id") === "lead-26" && params.get("pageSize") === "50";
    })).toBe(true));
    fireEvent.change(screen.getByLabelText("Filtrar por status"), { target: { value: "Concluída" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => {
      const params = new URL(String(input), "http://localhost").searchParams;
      return params.get("status") === "Concluída" && params.get("page") === "1";
    })).toBe(true));
  });

  it("oculta linhas antigas durante nova página e mostra erro sem resultado obsoleto", async () => {
    let rejectNext!: (reason: Error) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (String(input).startsWith("/api/tasks/references")) return Promise.resolve(jsonResponse([]));
      const page = new URL(String(input), "http://localhost").searchParams.get("page");
      if (page === "2") return new Promise((_, reject) => { rejectNext = reject; });
      return Promise.resolve(jsonResponse({ items: [task()], page: 1, pageSize: 25, hasMore: true }));
    });
    render(<TasksView />);
    expect(await screen.findByText("Revisar proposta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(screen.getByRole("status")).toHaveTextContent("Carregando tarefas");
    expect(screen.queryByRole("table", { name: "Lista de tarefas" })).not.toBeInTheDocument();
    rejectNext(new Error("Falha na página."));
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha na página.");
    expect(screen.queryByText("Revisar proposta")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Nenhuma tarefa encontrada" })).not.toBeInTheDocument();
  });

  it("exibe erro das opções sem remover tarefas carregadas", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(String(input).startsWith("/api/tasks/references")
        ? jsonResponse({ error: "Opções indisponíveis." }, false, 400)
        : jsonResponse({ items: [task()], page: 1, pageSize: 25, hasMore: false })),
    );
    render(<TasksView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Opções indisponíveis.");
    expect(screen.getByText("Revisar proposta")).toBeInTheDocument();
  });
  it("mostra carregamento antes da resposta inicial e depois renderiza a lista", async () => {
    let resolveTasks!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (input) =>
        String(input).startsWith("/api/tasks/references")
          ? Promise.resolve(jsonResponse([]))
          :
        new Promise((resolve) => {
          resolveTasks = resolve;
        }),
    );

    render(<TasksView />);

    expect(screen.getByRole("status")).toHaveTextContent("Carregando tarefas");
    expect(
      screen.queryByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).not.toBeInTheDocument();

    resolveTasks(jsonResponse({ items: [task()], page: 1, pageSize: 25, hasMore: false }));

    expect(await screen.findByText("Revisar proposta")).toBeInTheDocument();
    expect(screen.getByText(/30 min/)).toBeInTheDocument();
    expect(screen.getByText("1 tarefa(s) nesta página")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("separa detalhes, contexto, data, status e ações em cinco células", async () => {
    mockTasksFetch([
      task({
        contact_name: "Contato Fictício",
        contact_description: "Descrição fictícia do contato",
        responsible: "Pessoa responsável",
        display_status: "Atrasada",
      }),
    ]);
    render(<TasksView />);

    const table = await screen.findByRole("table", { name: "Lista de tarefas" });
    table.focus();
    expect(table).toHaveFocus();
    const [header, row] = within(table).getAllByRole("row");
    expect(
      within(header)
        .getAllByRole("columnheader")
        .map((column) => column.textContent),
    ).toEqual(["Tarefa", "Contexto", "Data e hora", "Status", "Ações"]);

    const cells = within(row).getAllByRole("cell");
    expect(cells).toHaveLength(5);
    const [details, context, date, status, actions] = cells.map((cell) =>
      within(cell),
    );
    expect(details.getByText("Revisar proposta")).toBeInTheDocument();
    expect(details.getByText("Reunião · 30 min")).toBeInTheDocument();
    expect(details.getByText("Alinhar próximos passos")).toBeInTheDocument();
    expect(
      details.getByText("Responsável: Pessoa responsável"),
    ).toBeInTheDocument();
    expect(context.getByText("Empresa Fictícia")).toBeInTheDocument();
    expect(context.getByText("Contato Fictício")).toBeInTheDocument();
    expect(
      context.getByText("Descrição fictícia do contato"),
    ).toBeInTheDocument();
    expect(context.getByText("Empresa")).toBeInTheDocument();
    expect(date.getByText(/14\/10\/2026.*10:30/)).toHaveAttribute(
      "datetime",
      "2026-10-14T13:30:00.000Z",
    );
    expect(cells[3]).toHaveTextContent(/^Atrasada$/);
    expect(status.queryByRole("button")).not.toBeInTheDocument();
    expect(
      actions.getByRole("link", { name: "Editar tarefa Revisar proposta" }),
    ).toBeInTheDocument();
    expect(
      actions.getByRole("button", { name: "Encerrar tarefa Revisar proposta" }),
    ).toBeInTheDocument();
    expect(
      actions.getByRole("button", { name: "Cancelar tarefa Revisar proposta" }),
    ).toBeInTheDocument();
  });

  it("mostra estado vazio para lista sem resultados", async () => {
    mockTasksFetch([]);
    render(<TasksView />);

    expect(
      await screen.findByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 tarefa(s) nesta página")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de tarefas" });
    expect(within(pagination).getByRole("combobox", { name: "Tarefas por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe erro de carregamento em vez de estado vazio", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/tasks/references")
        ? Promise.resolve(jsonResponse([]))
        : Promise.reject(new Error("Falha ao carregar tarefas.")),
    );
    render(<TasksView />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Falha ao carregar tarefas.",
    );
    expect(
      screen.queryByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).not.toBeInTheDocument();
  });

  it("filtra por status derivado Atrasada e por tipo, mantendo a contagem visível", async () => {
    mockTasksFetch([
      task({ id: "late", subject: "Acompanhamento atrasado", display_status: "Atrasada" }),
      task({
        id: "done",
        subject: "Reunião concluída",
        status: "Concluída",
        display_status: "Concluída",
      }),
      task({
        id: "call",
        subject: "Ligação agendada",
        contact_type: "Ligar",
      }),
    ]);
    render(<TasksView />);

    expect(await screen.findByText("Acompanhamento atrasado")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Atrasada" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filtrar por status"), {
      target: { value: "Atrasada" },
    });
    await waitFor(() => {
      expect(screen.getByText("Acompanhamento atrasado")).toBeInTheDocument();
      expect(screen.queryByText("Reunião concluída")).not.toBeInTheDocument();
      expect(screen.getByText("1 tarefa(s) nesta página")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Filtrar por tipo"), {
      target: { value: "Ligar" },
    });
    await waitFor(() => {
      expect(screen.queryByText("Acompanhamento atrasado")).not.toBeInTheDocument();
      expect(screen.getByText("0 tarefa(s) nesta página")).toBeInTheDocument();
    });
    expect(
      await screen.findByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).toBeInTheDocument();
  });

  it("combina tipo de vínculo com registro e mostra a descrição do contato na grade", async () => {
    mockTasksFetch([
      task({ id: "lead-task", subject: "Tarefa em lead", context: { type: "lead", id: "shared" }, context_name: "Lead A" }),
      task({ id: "op-1", subject: "Tarefa em oportunidade A", context: { type: "opportunity", id: "shared" }, context_name: "Oportunidade A", contact_name: "Contato A", contact_description: "Descrição fictícia do contato" }),
      task({ id: "op-2", subject: "Tarefa em oportunidade B", context: { type: "opportunity", id: "op-2" }, context_name: "Oportunidade B" }),
    ]);
    render(<TasksView />);
    expect(await screen.findByText("Tarefa em lead")).toBeInTheDocument();
    expect(screen.getByText("Descrição fictícia do contato")).toBeInTheDocument();
    const type = screen.getByLabelText("Filtrar por tipo de vínculo");
    const record = screen.getByLabelText("Filtrar por registro vinculado");
    expect(record).toBeDisabled();
    fireEvent.change(type, { target: { value: "opportunity" } });
    await waitFor(() => {
      expect(screen.queryByText("Tarefa em lead")).not.toBeInTheDocument();
      expect(screen.getByText("2 tarefa(s) nesta página")).toBeInTheDocument();
    });
    fireEvent.change(record, { target: { value: "op-2" } });
    await waitFor(() => {
      expect(screen.getByText("Tarefa em oportunidade B")).toBeInTheDocument();
      expect(screen.queryByText("Descrição fictícia do contato")).not.toBeInTheDocument();
    });
    fireEvent.change(type, { target: { value: "lead" } });
    expect(record).toHaveValue("");
    await waitFor(() => {
      expect(screen.getByText("Tarefa em lead")).toBeInTheDocument();
      expect(screen.getByText("1 tarefa(s) nesta página")).toBeInTheDocument();
    });
  });

  it("conclui diretamente e cancela apenas depois da confirmação", async () => {
    const fetchMock = mockTasksFetch([task()]);
    const confirmMock = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<TasksView />);

    fireEvent.click(await screen.findByRole("button", { name: "Encerrar tarefa Revisar proposta" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tasks/task-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ status: "Concluída" }),
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar tarefa Revisar proposta" }));
    expect(confirmMock).toHaveBeenCalledWith("Cancelar a tarefa “Revisar proposta”?");
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);

    confirmMock.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar tarefa Revisar proposta" }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2),
    );
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input) === "/api/tasks/task-1" &&
          init?.method === "PATCH" &&
          init.body === JSON.stringify({ status: "Cancelada" }),
      ),
    ).toBe(true);
  });

  it.each(["Concluída", "Cancelada"])("não oferece ações em tarefa %s", async (status) => {
    mockTasksFetch([task({ status, display_status: status })]);
    render(<TasksView />);

    const table = await screen.findByRole("table", { name: "Lista de tarefas" });
    const cells = within(table).getAllByRole("cell");
    expect(cells).toHaveLength(5);
    expect(cells[3]).toHaveTextContent(status);
    expect(cells[4]).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: /Encerrar tarefa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cancelar tarefa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Editar tarefa Revisar proposta" })).not.toBeInTheDocument();
  });

  it("mostra erro da alteração de status e permite tentar novamente", async () => {
    const fetchMock = mockTasksFetch([task()]);
    const { unmount } = render(<TasksView />);
    const action = await screen.findByRole("button", { name: "Encerrar tarefa Revisar proposta" });
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Não foi possível encerrar." }, false, 409));
    fireEvent.click(action);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível encerrar.");
    expect(action).toBeEnabled();
    unmount();
  });
});

describe("TasksView — criação", () => {
  it("pré-seleciona a oportunidade indicada na URL e cria tarefa no contexto correto", async () => {
    window.history.replaceState({}, "", "/tarefas/nova?context_type=opportunity&context_id=opportunity-1");
    const fetchMock = mockReferenceFetch();
    render(<TasksView mode="form" />);
    expect(await screen.findByRole("option", { name: "Oportunidade Fictícia" })).toBeInTheDocument();
    expect(screen.getByLabelText("Contexto *")).toHaveValue("opportunity");
    expect(screen.getByLabelText("Oportunidade *")).toHaveValue("opportunity-1");
    expect(screen.getByLabelText("Oportunidade *")).toBeDisabled();
    expect(screen.getByLabelText("Contexto *")).toBeDisabled();
    expect(screen.getByLabelText("Empresa vinculada")).toHaveAttribute("readonly");
    fireEvent.change(screen.getByRole("textbox", { name: "Assunto *" }), { target: { value: "Revisar" } });
    fireEvent.change(screen.getByLabelText("Data e hora *"), { target: { value: "2026-10-14T10:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tarefas"));
    expect(newTaskBody(fetchMock).context).toEqual({ type: "opportunity", id: "opportunity-1" });
  });

  it("permite criar tarefa de empresa sem contato relacionado nem duração", async () => {
    const fetchMock = mockReferenceFetch();
    render(<TasksView mode="form" />);

    await screen.findByRole("option", { name: "Empresa Fictícia" });
    for (const type of ["Tarefa", "Ligar", "Reunião", "Almoço", "Visita", "WhatsApp"]) {
      expect(screen.getByRole("option", { name: new RegExp(`${type}$`) })).toBeInTheDocument();
    }
    expect(screen.queryByRole("option", { name: "Empresa Inativa" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Contato relacionado (opcional)")).not.toBeRequired();
    fillRequiredTaskFields();
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tarefas"));
    expect(newTaskBody(fetchMock)).toEqual({
      contact_type: "Tarefa",
      subject: "Retornar sobre a proposta",
      scheduled_at: "2026-10-14T13:30:00.000Z",
      context: { type: "company", id: "company-1" },
    });
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("inclui contato relacionado selecionado e duração quando informados", async () => {
    const fetchMock = mockReferenceFetch();
    render(<TasksView mode="form" />);
    await screen.findByRole("option", { name: "Empresa Fictícia" });
    fillRequiredTaskFields();
    fireEvent.change(screen.getByLabelText("Contato relacionado (opcional)"), {
      target: { value: "contact-1" },
    });
    fireEvent.change(screen.getByLabelText("Duração (minutos)"), {
      target: { value: "45" },
    });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "  Pessoa responsável  " } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tarefas"));
    expect(newTaskBody(fetchMock)).toMatchObject({
      duration_minutes: 45,
      related_contact_id: "contact-1",
      responsible: "Pessoa responsável",
      context: { type: "company", id: "company-1" },
    });
  });

  it.each([
    ["contact", "Contato", "contact-1"],
    ["opportunity", "Oportunidade", "opportunity-1"],
    ["lead", "Lead", "lead-1"],
  ] as const)("envia o payload do contexto %s", async (contextType, label, id) => {
    const fetchMock = mockReferenceFetch();
    render(<TasksView mode="form" />);
    await screen.findByRole("option", { name: "Empresa Fictícia" });

    fireEvent.change(screen.getByLabelText("Contexto *"), {
      target: { value: contextType },
    });
    fireEvent.change(screen.getByLabelText(`${label} *`), { target: { value: id } });
    fireEvent.change(screen.getByRole("textbox", { name: "Assunto *" }), {
      target: { value: `Ação para ${label}` },
    });
    fireEvent.change(screen.getByLabelText("Data e hora *"), {
      target: { value: "2026-10-14T10:30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tarefas"));
    expect(newTaskBody(fetchMock)).toMatchObject({
      subject: `Ação para ${label}`,
      context: { type: contextType, id },
    });
    expect(newTaskBody(fetchMock)).not.toHaveProperty("related_contact_id");
  });

  it("valida campos obrigatórios e mantém os dados após erro de criação", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url in references)
        return jsonResponse(references[url as keyof typeof references]);
      return init?.method === "POST"
        ? jsonResponse({ error: "Não foi possível salvar a tarefa." }, false, 400)
        : jsonResponse([]);
    });
    render(<TasksView mode="form" />);
    await screen.findByRole("option", { name: "Empresa Fictícia" });

    const submit = screen.getByRole("button", { name: "Criar tarefa" });
    fireEvent.click(submit);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);

    fillRequiredTaskFields();
    fireEvent.change(screen.getByRole("textbox", { name: "Assunto *" }), {
      target: { value: "Assunto preservado" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: "Descrição preservada" },
    });
    fireEvent.click(submit);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível salvar a tarefa.",
    );
    expect(screen.getByRole("textbox", { name: "Assunto *" })).toHaveValue(
      "Assunto preservado",
    );
    expect(screen.getByLabelText("Descrição")).toHaveValue("Descrição preservada");
    expect(screen.getByLabelText("Data e hora *")).toHaveValue("2026-10-14T10:30");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("identifica o campo inválido sem gravar e oferece Cancelar para descartar", async () => {
    const fetchMock = mockReferenceFetch();
    render(<TasksView mode="form" />);
    await screen.findByRole("option", { name: "Empresa Fictícia" });
    fillRequiredTaskFields();
    const subject = screen.getByRole("textbox", { name: "Assunto *" });
    fireEvent.change(subject, { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    expect(subject).toHaveAttribute("aria-invalid", "true");
    expect(subject).toHaveAccessibleDescription("Informe um assunto.");
    expect(screen.getByLabelText("Data e hora *")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/tarefas");
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });
});

describe("TasksView — edição", () => {
  it("carrega tarefa e referências, preserva contexto na edição e envia PUT", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/tasks/task-7" && !init?.method)
        return jsonResponse(
          task({
            id: "task-7",
            contact_type: "WhatsApp",
            subject: "Acompanhar lead",
            description: null,
            duration_minutes: null,
            status: "Agendada",
            context: { type: "lead", id: "lead-1" },
            context_name: "Lead Fictício",
          }),
        );
      if (url in references)
        return jsonResponse(references[url as keyof typeof references]);
      if (url === "/api/tasks/task-7" && init?.method === "PUT")
        return jsonResponse({ id: "task-7" });
      return jsonResponse([]);
    });
    render(<TasksView mode="edit" taskId="task-7" />);

    expect(await screen.findByRole("heading", { name: "Editar tarefa" })).toBeInTheDocument();
    expect(screen.getByLabelText("Contexto *")).toHaveValue("lead");
    expect(screen.getByLabelText("Contexto *")).toBeDisabled();
    expect(screen.getByLabelText("Lead *")).toHaveValue("lead-1");
    expect(screen.getByLabelText("Lead *")).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Assunto *" })).toHaveValue("Acompanhar lead");
    expect(screen.getByLabelText("Duração (minutos)")).toHaveValue(null);

    fireEvent.change(screen.getByRole("textbox", { name: "Assunto *" }), {
      target: { value: "Lead atualizado" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tarefas"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tasks/task-7",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          contact_type: "WhatsApp",
          subject: "Lead atualizado",
          scheduled_at: "2026-10-14T13:30:00.000Z",
        }),
      }),
    );
  });

  it("apresenta erro ao carregar tarefa inexistente", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: "Tarefa não encontrada." }, false, 404),
    );
    render(<TasksView mode="edit" taskId="missing" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Tarefa não encontrada.");
    expect(screen.queryByRole("button", { name: "Salvar alterações" })).not.toBeInTheDocument();
  });

  it.each(["Concluída", "Cancelada"])("não abre formulário para tarefa %s por URL direta", async (status) => {
    mockReferenceFetch().mockResolvedValueOnce(jsonResponse([]));
    vi.mocked(fetch).mockImplementation(async (input) => String(input) === "/api/tasks/task-1"
      ? jsonResponse(task({ status }))
      : jsonResponse([]));
    render(<TasksView mode="edit" taskId="task-1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Tarefa encerrada ou cancelada não pode ser alterada.");
    expect(screen.queryByRole("button", { name: "Salvar alterações" })).not.toBeInTheDocument();
  });
});
