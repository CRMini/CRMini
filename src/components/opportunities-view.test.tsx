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
const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

import OpportunitiesView from "./opportunities-view";

function ok(body: unknown) {
  return { ok: true, json: async () => body } as Response;
}

function opportunitiesResponse(input: RequestInfo | URL, rows: unknown[], hasMore = false) {
  return String(input).startsWith("/api/opportunities?paginated=1")
    ? ok({ items: rows, page: 1, pageSize: 25, hasMore })
    : ok(rows);
}

function failed(body: unknown) {
  return { ok: false, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  push.mockReset();
});

describe("Lista de oportunidades", () => {
  it("pagina somente a grade e reinicia página com busca, status e tamanho", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/opportunities/options") return ok({ technology: [], service_type: [] });
      if (url === "/api/companies?view=references") return ok([]);
      const params = new URL(url, "http://localhost").searchParams;
      const current = Number(params.get("page"));
      return ok({
        items: [{
          id: `opp-${current}`, name: `Projeto ${current}`,
          status: "Proposta", company_name: "Empresa", contact_name: "Contato",
          opened_at: "2026-10-01",
        }],
        page: current,
        pageSize: Number(params.get("pageSize")),
        hasMore: current === 1,
      });
    });
    render(<OpportunitiesView />);
    expect(await screen.findByText("Projeto 1")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de oportunidades" });
    expect(within(pagination).getByRole("combobox", { name: "Oportunidades por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledWith("/api/opportunities?paginated=1&page=1&pageSize=25&sort=asc");
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Projeto 2")).toBeInTheDocument();
    expect(screen.getByText("Página 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Oportunidades por página"), { target: { value: "50" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/opportunities?paginated=1&page=1&pageSize=50&sort=asc",
    ));
    fireEvent.change(screen.getByLabelText("Filtrar por status"), { target: { value: "Proposta" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/opportunities?paginated=1&page=1&pageSize=50&sort=asc&status=Proposta",
    ));
    fireEvent.change(screen.getByLabelText("Buscar oportunidades"), { target: { value: "Pessoa" } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/opportunities?paginated=1&page=1&pageSize=50&sort=asc&q=Pessoa&status=Proposta",
    ));
    expect(screen.getByText("1 oportunidade(s) nesta página")).toBeInTheDocument();
  });

  it("mantém o Kanban com lista completa e filtros locais sem refazer a consulta", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/companies?view=references") return ok([]);
      if (String(input) === "/api/opportunities/options") return ok({ technology: [], service_type: [] });
      const rows = [
        { id: "a", name: "Projeto A", company_name: "Empresa A", contact_name: "Contato A", status: "Proposta" },
        { id: "b", name: "Projeto B", company_name: "Empresa B", contact_name: "Contato B", status: "Ganha" },
      ];
      return opportunitiesResponse(input, rows);
    });
    render(<OpportunitiesView />);
    await screen.findByText("Projeto A");
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const board = await screen.findByRole("region", { name: "Kanban de oportunidades" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/opportunities"));
    expect(board).toHaveTextContent("Projeto A");
    expect(board).toHaveTextContent("Projeto B");
    const calls = fetchMock.mock.calls.length;
    fireEvent.change(screen.getByLabelText("Buscar oportunidades"), { target: { value: "Projeto A" } });
    expect(board).not.toHaveTextContent("Projeto B");
    fireEvent.change(screen.getByLabelText("Filtrar por status"), { target: { value: "Ganha" } });
    expect(screen.getByText("0 oportunidade(s)")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });
  it("formata valor em centavos, aceita novas opções e salva receita recorrente", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
       if (String(input) === "/api/companies?view=references") return ok([{ id: "company-1", company_name: "Empresa Exemplo", is_active: true, contacts: [{ id: "contact-1", full_name: "Pessoa Exemplo" }] }]);
      if (String(input) === "/api/opportunities/options" && init?.method === "POST") {
        const { name } = JSON.parse(String(init.body));
        return ok({ name });
      }
      if (init?.method === "POST") return ok({ id: "opp-1" });
      return ok([]);
    });
    render(<OpportunitiesView mode="form" />);
    await screen.findByRole("option", { name: "Empresa Exemplo" });
    const recurringCheckbox = screen.getByLabelText("Receita recorrente");
    expect(recurringCheckbox.closest(".opportunity-recurring-field")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Nome/), { target: { value: "Projeto novo" } });
    fireEvent.change(screen.getByLabelText(/Empresa/), { target: { value: "company-1" } });
    fireEvent.change(screen.getByLabelText(/Contato/), { target: { value: "contact-1" } });
    for (const [label, name] of [["Tecnologia", "Tecnologia nova"], ["Tipo do serviço", "Serviço novo"]]) {
      fireEvent.click(screen.getAllByRole("button", { name: "+ Adicionar opção" })[label === "Tecnologia" ? 0 : 1]);
      fireEvent.change(screen.getByRole("textbox", { name: `Nova opção para ${label}` }), { target: { value: name } });
      fireEvent.click(screen.getByRole("button", { name: "Salvar opção" }));
      await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(name));
    }
    fireEvent.change(screen.getByLabelText("Valor (BRL)"), { target: { value: "123456" } });
    expect(screen.getByLabelText("Valor (BRL)")).toHaveValue("1.234,56");
    fireEvent.click(screen.getByLabelText("Receita recorrente"));
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar oportunidade" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const request = fetchMock.mock.calls.find(([input, init]) => String(input) === "/api/opportunities" && init?.method === "POST");
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({
      technology: "Tecnologia nova", service_type: "Serviço novo",
      value: "1234.56", currency: "BRL", recurring_revenue: 1,
    });
  });
  it("ordena por previsão de fechamento e alterna para Kanban sem mudar o status", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/companies?view=references") return ok([]);
      const rows = [
        { id: "early", name: "Projeto Anterior", company_name: "Empresa A", contact_name: "Pessoa A", status: "Em andamento", expected_close_at: "2026-11-01", opened_at: "2026-10-02" },
        { id: "late", name: "Projeto Posterior", company_name: "Empresa B", contact_name: "Pessoa B", status: "Proposta", expected_close_at: "2026-12-10", opened_at: "2026-10-01" },
      ];
      return opportunitiesResponse(input, String(input).includes("sort=desc") ? [...rows].reverse() : rows);
    });
    render(<OpportunitiesView />);
    await screen.findByText("Projeto Posterior");
    expect(screen.queryByLabelText("Filtrar por empresa")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Visualização das oportunidades" }).parentElement)
      .toHaveClass("contact-filters");
    const table = screen.getByRole("table", { name: "Lista de oportunidades" });
    expect(table.querySelectorAll(".opportunity-table-row")[0]).toHaveTextContent("Projeto Anterior");
    fireEvent.click(screen.getByRole("button", { name: /Previsão de fechamento/ }));
    await waitFor(() => expect(
      screen.getByRole("table", { name: "Lista de oportunidades" }).querySelectorAll(".opportunity-table-row")[0],
    ).toHaveTextContent("Projeto Posterior"));
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(screen.getByRole("button", { name: "Kanban" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.getByRole("region", { name: "Kanban de oportunidades" })).toHaveTextContent("Projeto Anterior"));
    expect(screen.getByRole("link", { name: /Projeto Posterior/ })).toHaveAttribute("href", "/oportunidades/late");
  });
  it("mostra a moeda real dos valores no Kanban", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).startsWith("/api/opportunities") ? opportunitiesResponse(input, [
        { id: "usd", name: "Projeto dólar", company_name: "Empresa A", contact_name: "Pessoa A", status: "Proposta", value: "1234.56", currency: "USD" },
        { id: "brl", name: "Projeto real", company_name: "Empresa B", contact_name: "Pessoa B", status: "Ganha", value: "20.00", currency: "BRL" },
      ]) : ok([]),
    );
    render(<OpportunitiesView />);
    await screen.findByText("Projeto dólar");
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    await waitFor(() => expect(screen.getByRole("link", { name: /Projeto dólar/ })).toHaveTextContent("USD 1.234,56"));
    expect(screen.getByRole("link", { name: /Projeto real/ })).toHaveTextContent("BRL 20,00");
  });
  it("usa o quadro rolável de Leads, mantém filtros e permite abrir cartões pelo teclado", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).startsWith("/api/opportunities") ? opportunitiesResponse(input, [
        { id: "first", name: "Projeto A", company_name: "Empresa A", contact_name: "Pessoa A", status: "Em andamento" },
        { id: "second", name: "Projeto B", company_name: "Empresa B", contact_name: "Pessoa B", status: "Proposta" },
      ]) : ok([]),
    );
    render(<OpportunitiesView />);
    await screen.findByText("Projeto A");
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    const board = await screen.findByRole("region", { name: "Kanban de oportunidades" });
    expect(board).toHaveClass("lead-kanban");
    expect(board).toHaveAttribute("tabindex", "0");
    board.focus();
    expect(board).toHaveFocus();
    expect(board.querySelectorAll(".lead-kanban-column")).toHaveLength(6);
    expect(board.querySelectorAll(".lead-kanban-card")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Aceite da proposta" })).toHaveTextContent(
      "Nenhuma oportunidade neste status.",
    );
    const card = screen.getByRole("link", { name: /Projeto A/ });
    card.focus();
    expect(card).toHaveFocus();
    expect(card).toHaveAttribute("href", "/oportunidades/first");
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por status" }), {
      target: { value: "Proposta" },
    });
    expect(screen.getByRole("button", { name: "Kanban" })).toHaveAttribute("aria-pressed", "true");
    expect(board.querySelectorAll(".lead-kanban-card")).toHaveLength(1);
    expect(board).not.toHaveTextContent("Projeto A");
    expect(board).toHaveTextContent("Projeto B");
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(screen.queryByRole("region", { name: "Kanban de oportunidades" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filtrar por status" })).toHaveValue("Proposta");
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
  });
  it("mostra carregamento sem exibir o vazio enquanto a primeira resposta está pendente", async () => {
    const pending: Array<{ url: string; resolve: (response: Response) => void }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (input) =>
        new Promise((done) => {
          pending.push({ url: String(input), resolve: done });
        }),
    );

    render(<OpportunitiesView />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Carregando oportunidades",
    );
    expect(
      screen.queryByRole("heading", {
        name: "Nenhuma oportunidade encontrada",
      }),
    ).not.toBeInTheDocument();

    pending.forEach(({ url, resolve }) => resolve(opportunitiesResponse(url, [])));

    expect(
      await screen.findByRole("heading", {
        name: "Nenhuma oportunidade encontrada",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe as oportunidades retornadas pela API", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
       if (String(input) === "/api/companies?view=references") return ok([]);
      return opportunitiesResponse(input, [
        {
          id: "opportunity-1",
          company_id: "client-1",
          name: "Projeto Exemplo",
          company_name: "Empresa Alfa",
          contact_name: "Pessoa Exemplo",
          status: "Em andamento",
          value: "1000.00",
          currency: "BRL",
          opened_at: "2026-10-01",
          expected_close_at: "2026-11-01",
          service_type: "Implantação",
          technology: "Next.js",
        },
      ]);
    });

    render(<OpportunitiesView />);

    expect(await screen.findByText("Projeto Exemplo")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Ver detalhes de Projeto Exemplo" }),
    ).toHaveAttribute("href", "/oportunidades/opportunity-1");
    const editAction = screen.getByRole("link", {
      name: "Editar oportunidade Projeto Exemplo",
    });
    expect(editAction).toHaveAttribute(
      "href",
      "/oportunidades/opportunity-1/editar",
    );
    expect(editAction).toHaveClass("row-action");
    expect(editAction).toHaveAttribute(
      "data-tooltip",
      "Editar oportunidade Projeto Exemplo",
    );
    expect(editAction.querySelector('[aria-hidden="true"]')).toHaveTextContent(
      "✎",
    );
    expect(editAction.closest(".opportunity-row-actions")).toHaveAttribute(
      "data-label",
      "Ações",
    );
    expect(screen.getByText("1 oportunidade(s) nesta página")).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Lista de oportunidades" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: "Nenhuma oportunidade encontrada",
      }),
    ).not.toBeInTheDocument();
  });

  it("carrega e salva a edição da oportunidade", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
         if (url === "/api/companies?view=references")
          return ok([
            {
              id: "client-1",
              company_name: "Empresa Alfa",
              is_active: true,
              contacts: [{ id: "contact-1", full_name: "Ana Souza" }],
            },
          ]);
        if (url === "/api/opportunities/opp-1" && !init)
          return ok({
            id: "opp-1",
            name: "Projeto Original",
            company_id: "client-1",
            contact_id: "contact-1",
            company_name: "Empresa Alfa",
            contact_name: "Ana Souza",
            status: "Proposta",
            currency: "BRL",
            value: "1000.00",
            opened_at: "2026-10-01",
            expected_close_at: null,
            loss_reason: null,
          });
        if (url === "/api/opportunities/opp-1" && init?.method === "PUT")
          return ok({ id: "opp-1" });
        return ok([]);
      });

    render(<OpportunitiesView mode="edit" id="opp-1" />);

    const name = await screen.findByLabelText(/Nome/);
    expect(name).toHaveValue("Projeto Original");

    fireEvent.change(name, { target: { value: "Projeto Revisado" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar oportunidade" }),
    );

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/oportunidades/opp-1"),
    );

    const put = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/opportunities/opp-1" && init?.method === "PUT",
    );
    expect(put).toBeDefined();
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({
      name: "Projeto Revisado",
      company_id: "client-1",
      contact_id: "contact-1",
    });
  });

  it("preserva empresa inativa e contato inativo na edição com referências compactas", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/companies?view=references")
        return ok([{ id: "client-1", company_name: "Empresa Inativa", is_active: false, contacts: [] }]);
      if (url === "/api/opportunities/opp-1")
        return ok({
          id: "opp-1", name: "Projeto", company_id: "client-1", contact_id: "contact-1",
          company_name: "Empresa Inativa", contact_name: "Contato Inativo", status: "Proposta",
          currency: "BRL", value: "100.00", opened_at: "2026-10-01",
        });
      return ok([]);
    });
    render(<OpportunitiesView mode="edit" id="opp-1" />);
    expect(await screen.findByRole("option", { name: "Empresa Inativa (inativo)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Contato Inativo (inativo)" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Empresa/)).toHaveValue("client-1");
    expect(screen.getByLabelText(/Contato/)).toHaveValue("contact-1");
    expect(fetchMock).toHaveBeenCalledWith("/api/companies?view=references");
    expect(fetchMock).not.toHaveBeenCalledWith("/api/companies");
  });

  it("busca oportunidades sem exigir acentos", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
       if (String(input) === "/api/companies?view=references") return ok([]);
      const rows = [
        {
          id: "opportunity-1",
          company_id: "client-1",
          name: "Projeto Alfa",
          company_name: "Empresa José",
          contact_name: "Pessoa Exemplo",
          status: "Em andamento",
          value: "1000.00",
          currency: "BRL",
          opened_at: "2026-10-01",
          expected_close_at: "2026-11-01",
        },
        {
          id: "opportunity-2",
          company_id: "client-2",
          name: "Projeto Beta",
          company_name: "Empresa Bia",
          contact_name: "Outra Pessoa",
          status: "Proposta",
          value: "2000.00",
          currency: "BRL",
          opened_at: "2026-10-02",
          expected_close_at: "2026-11-02",
        },
      ];
      return opportunitiesResponse(input, String(input).includes("q=jose") ? rows.slice(0, 1) : rows);
    });

    render(<OpportunitiesView />);
    await screen.findByText("Projeto Alfa");

    fireEvent.change(screen.getByLabelText("Buscar oportunidades"), {
      target: { value: "jose" },
    });

    expect(screen.getByText("Projeto Alfa")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Projeto Beta")).not.toBeInTheDocument());
  });

  it("exibe o estado vazio quando a API responde sem oportunidades", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => opportunitiesResponse(input, []));

    render(<OpportunitiesView />);

    expect(
      await screen.findByRole("heading", {
        name: "Nenhuma oportunidade encontrada",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("0 oportunidade(s) nesta página")).toBeInTheDocument();
    const pagination = screen.getByRole("navigation", { name: "Páginas de oportunidades" });
    expect(within(pagination).getByRole("combobox", { name: "Oportunidades por página" })).toHaveValue("25");
    expect(within(pagination).getByRole("button", { name: "Próxima" })).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("exibe a mensagem de erro e não o vazio quando a API falha", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
       if (String(input) === "/api/companies?view=references") return ok([]);
      if (String(input) === "/api/opportunities/options") return ok({ technology: [], service_type: [] });
      return failed({ error: "Falha ao carregar oportunidades." });
    });

    render(<OpportunitiesView />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Falha ao carregar oportunidades.",
    );
    expect(
      screen.queryByRole("heading", {
        name: "Nenhuma oportunidade encontrada",
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
