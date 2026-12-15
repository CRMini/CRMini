import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    jsonResponse(tasks),
  );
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
  it("mostra carregamento antes da resposta inicial e depois renderiza a lista", async () => {
    let resolveTasks!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTasks = resolve;
        }),
    );

    render(<TasksView />);

    expect(screen.getByRole("status")).toHaveTextContent("Carregando tarefas");
    expect(
      screen.queryByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).not.toBeInTheDocument();

    resolveTasks(jsonResponse([task()]));

    expect(await screen.findByText("Revisar proposta")).toBeInTheDocument();
    expect(screen.getByText(/30 min/)).toBeInTheDocument();
    expect(screen.getByText("1 tarefa(s)")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("mostra estado vazio para lista sem resultados", async () => {
    mockTasksFetch([]);
    render(<TasksView />);

    expect(
      await screen.findByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 tarefa(s)")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe erro de carregamento em vez de estado vazio", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Falha ao carregar tarefas."),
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
    expect(screen.getByText("Acompanhamento atrasado")).toBeInTheDocument();
    expect(screen.queryByText("Reunião concluída")).not.toBeInTheDocument();
    expect(screen.getByText("1 tarefa(s)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filtrar por tipo"), {
      target: { value: "Ligar" },
    });
    expect(screen.queryByText("Acompanhamento atrasado")).not.toBeInTheDocument();
    expect(screen.getByText("0 tarefa(s)")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Nenhuma tarefa encontrada" }),
    ).toBeInTheDocument();
  });

  it("conclui diretamente e cancela apenas depois da confirmação", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input, init) => {
        if (String(input) === "/api/tasks" && init?.method === "PATCH")
          return jsonResponse({ id: "task-1" });
        return jsonResponse([task()]);
      },
    );
    const confirmMock = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<TasksView />);

    fireEvent.click(await screen.findByRole("button", { name: "Concluir tarefa Revisar proposta" }));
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

  it("não oferece ações de concluir ou cancelar em tarefa que não está agendada", async () => {
    mockTasksFetch([task({ status: "Concluída", display_status: "Concluída" })]);
    render(<TasksView />);

    await screen.findByText("Revisar proposta");
    expect(screen.queryByRole("button", { name: /Concluir tarefa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cancelar tarefa/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Editar tarefa Revisar proposta" })).toHaveAttribute(
      "href",
      "/tarefas/task-1/editar",
    );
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
      expect(screen.getByRole("option", { name: type })).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tarefas"));
    expect(newTaskBody(fetchMock)).toMatchObject({
      duration_minutes: 45,
      related_contact_id: "contact-1",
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
});
