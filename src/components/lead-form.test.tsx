import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push, refresh } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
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

import LeadForm from "./lead-form";

const references = {
  industries: [{ id: "industry-tecnologia", name: "Tecnologia" }],
  segments: [{ id: "segment-enterprise", name: "Enterprise" }],
  cities: [{ id: "city-sao-paulo", name: "São Paulo" }],
  countries: [
    { id: "country-brasil", name: "Brasil" },
    { id: "country-mexico", name: "México" },
  ],
  job_titles: [{ id: "job-title-gerente-de-ti", name: "Gerente de TI" }],
  lead_sources: [{ id: "lead-source-site", name: "Site" }],
};

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function mockFetch(
  postResponse: () => Response = () => jsonResponse({ id: "lead-1" }, 201),
) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references") return jsonResponse(references);
      if (url === "/api/leads" && init?.method === "POST")
        return postResponse();
      throw new Error(`fetch inesperado: ${url}`);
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
  push.mockReset();
  refresh.mockReset();
});

describe("Formulário de lead", () => {
  it("renderiza as três seções e o cabeçalho", async () => {
    mockFetch();
    render(<LeadForm />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Novo lead" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Informações básicas" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Qualificação comercial",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Comunicação" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /voltar para leads/i }),
    ).toHaveAttribute("href", "/leads");

    await screen.findByRole("option", { name: "São Paulo" });
  });

  it("carrega as opções das listas de referência", async () => {
    mockFetch();
    render(<LeadForm />);

    expect(
      await screen.findByRole("option", { name: "Tecnologia" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Gerente de TI" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Site" })).toBeInTheDocument();
  });

  it("mostra o endereço do contato só quando não é o da empresa", async () => {
    mockFetch();
    render(<LeadForm />);

    await screen.findByRole("option", { name: "São Paulo" });
    expect(
      screen.queryByLabelText("Endereço do contato"),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByLabelText("Endereço do contato é o mesmo da empresa"),
    );

    expect(screen.getByLabelText("Endereço do contato")).toBeInTheDocument();
    expect(screen.getByLabelText("CEP do contato")).toBeInTheDocument();
  });

  it("envia o lead com o status implícito e redireciona para a lista", async () => {
    const fetchMock = mockFetch();
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    fireEvent.change(screen.getByLabelText("Razão social"), {
      target: { value: "Empresa Alfa Ltda." },
    });
    fireEvent.change(screen.getByLabelText("Nome fantasia"), {
      target: { value: "Alfa" },
    });

    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/leads"));

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url) === "/api/leads" && init?.method === "POST",
    );
    expect(postCall).toBeTruthy();
    const body = JSON.parse(String(postCall?.[1]?.body));
    expect(body).toMatchObject({
      company_name: "Empresa Alfa Ltda.",
      trade_name: "Alfa",
      contact_same_address: 1,
    });
    expect(body).not.toHaveProperty("status");
    expect(refresh).toHaveBeenCalled();
  });

  it("mantém o formulário e exibe o erro da API", async () => {
    mockFetch(() =>
      jsonResponse({ error: "CNPJ inválido. Informe os 14 dígitos." }, 400),
    );
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    fireEvent.change(screen.getByLabelText("Razão social"), {
      target: { value: "Empresa Alfa Ltda." },
    });
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "CNPJ inválido. Informe os 14 dígitos.",
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Razão social")).toHaveValue(
      "Empresa Alfa Ltda.",
    );
  });

  it("mostra erro quando as opções não carregam", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: "Não foi possível carregar as opções." }, 400),
    );
    render(<LeadForm />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível carregar as opções.",
    );
  });

  it("adiciona opção de referência e já a seleciona", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/leads/references" && !init?.method)
          return jsonResponse(references);
        if (url === "/api/leads/references" && init?.method === "POST")
          return jsonResponse({ id: "industry-nova", name: "Saúde" }, 201);
        throw new Error(`fetch inesperado: ${url}`);
      });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    const field = screen
      .getByLabelText("Setor de atuação")
      .closest(".form-field") as HTMLElement;
    fireEvent.click(
      within(field).getByRole("button", { name: /adicionar opção/i }),
    );
    fireEvent.change(
      within(field).getByLabelText("Nova opção para Setor de atuação"),
      { target: { value: "Saúde" } },
    );
    fireEvent.click(
      within(field).getByRole("button", { name: "Salvar opção" }),
    );

    expect(
      await within(field).findByRole("option", { name: "Saúde" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Setor de atuação")).toHaveValue(
      "industry-nova",
    );

    const post = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/leads/references" && init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      type: "industries",
      name: "Saúde",
    });
  });

  it("usa a opção existente quando a nova já foi cadastrada", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url === "/api/leads/references" && init?.method === "POST")
        return jsonResponse({ error: "Essa opção já existe." }, 409);
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    const field = screen
      .getByLabelText("Setor de atuação")
      .closest(".form-field") as HTMLElement;
    fireEvent.click(
      within(field).getByRole("button", { name: /adicionar opção/i }),
    );
    fireEvent.change(
      within(field).getByLabelText("Nova opção para Setor de atuação"),
      { target: { value: "tecnologia" } },
    );
    fireEvent.click(
      within(field).getByRole("button", { name: "Salvar opção" }),
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Setor de atuação")).toHaveValue(
        "industry-tecnologia",
      ),
    );
    expect(within(field).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("aplica máscara no CNPJ e aponta erro ao sair do campo", async () => {
    mockFetch();
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    const cnpj = screen.getByLabelText("CNPJ");
    fireEvent.change(cnpj, { target: { value: "11222333000181" } });
    expect(cnpj).toHaveValue("11.222.333/0001-81");

    fireEvent.change(cnpj, { target: { value: "111" } });
    fireEvent.blur(cnpj);

    expect(
      within(cnpj.closest(".form-field") as HTMLElement).getByRole("alert"),
    ).toHaveTextContent("CNPJ inválido. Informe os 14 dígitos.");
  });

  it("não envia quando há erro de formato no campo", async () => {
    const fetchMock = mockFetch();
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    fireEvent.change(screen.getByLabelText("CNPJ"), {
      target: { value: "111" },
    });
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    expect(push).not.toHaveBeenCalled();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url) === "/api/leads" && init?.method === "POST",
      ),
    ).toBe(false);
  });

  it("consulta o ViaCEP e preenche o endereço da empresa", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/leads/references" && !init?.method)
          return jsonResponse(references);
        if (url.startsWith("/api/cep?"))
          return jsonResponse({
            postal_code: "01310-100",
            street: "Avenida Paulista",
            city: "São Paulo",
            state: "SP",
          });
        throw new Error(`fetch inesperado: ${url}`);
      });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "São Paulo" });

    const cep = screen.getByLabelText("CEP");
    fireEvent.change(cep, { target: { value: "01310100" } });
    fireEvent.blur(cep);

    await waitFor(() =>
      expect(screen.getByLabelText("Endereço")).toHaveValue("Avenida Paulista"),
    );
    expect(screen.getByLabelText("Cidade")).toHaveValue("city-sao-paulo");
    expect(screen.getByLabelText("Estado")).toHaveValue("SP");
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).startsWith("/api/cep?cep=01310100"),
      ),
    ).toBe(true);
  });

  it("não sobrescreve o endereço já digitado ao consultar o CEP", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url.startsWith("/api/cep?"))
        return jsonResponse({
          postal_code: "01310-100",
          street: "Avenida Paulista",
          city: "São Paulo",
          state: "SP",
        });
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "São Paulo" });

    fireEvent.change(screen.getByLabelText("Endereço"), {
      target: { value: "Rua Digitada Pelo Usuário" },
    });
    const cep = screen.getByLabelText("CEP");
    fireEvent.change(cep, { target: { value: "01310100" } });
    fireEvent.blur(cep);

    await waitFor(() =>
      expect(screen.getByLabelText("Cidade")).toHaveValue("city-sao-paulo"),
    );
    expect(screen.getByLabelText("Endereço")).toHaveValue(
      "Rua Digitada Pelo Usuário",
    );
  });

  it("cadastra cidade desconhecida devolvida pelo ViaCEP", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url === "/api/leads/references" && init?.method === "POST")
        return jsonResponse({ id: "city-campinas", name: "Campinas" }, 201);
      if (url.startsWith("/api/cep?"))
        return jsonResponse({
          postal_code: "13010-111",
          street: "Rua Barão de Jaguara",
          city: "Campinas",
          state: "SP",
        });
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "São Paulo" });

    const cep = screen.getByLabelText("CEP");
    fireEvent.change(cep, { target: { value: "13010111" } });
    fireEvent.blur(cep);

    expect(
      await screen.findByRole("option", { name: "Campinas" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Cidade")).toHaveValue("city-campinas");
  });

  it("não consulta o ViaCEP quando o país não é o Brasil", async () => {
    const fetchMock = mockFetch();
    render(<LeadForm />);
    await screen.findByRole("option", { name: "México" });

    fireEvent.change(screen.getByLabelText("País"), {
      target: { value: "country-mexico" },
    });
    const cep = screen.getByLabelText("CEP");
    fireEvent.change(cep, { target: { value: "01310100" } });
    fireEvent.blur(cep);

    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(0));
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/cep?")),
    ).toBe(false);
  });

  it("mostra o erro do CEP não encontrado sem limpar o formulário", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url.startsWith("/api/cep?"))
        return jsonResponse(
          { error: "CEP não encontrado. Confira o número informado." },
          404,
        );
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "São Paulo" });

    fireEvent.change(screen.getByLabelText("Razão social"), {
      target: { value: "Empresa Alfa Ltda." },
    });
    const cep = screen.getByLabelText("CEP");
    fireEvent.change(cep, { target: { value: "99999999" } });
    fireEvent.blur(cep);

    expect(
      await within(cep.closest(".form-field") as HTMLElement).findByRole(
        "alert",
      ),
    ).toHaveTextContent("CEP não encontrado. Confira o número informado.");
    expect(screen.getByLabelText("Razão social")).toHaveValue(
      "Empresa Alfa Ltda.",
    );
  });

  it("consulta o ViaCEP do endereço do contato", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url.startsWith("/api/cep?"))
        return jsonResponse({
          postal_code: "09000-000",
          street: "Rua do Contato",
          city: "São Paulo",
          state: "SP",
        });
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm />);
    await screen.findByRole("option", { name: "São Paulo" });

    fireEvent.click(
      screen.getByLabelText("Endereço do contato é o mesmo da empresa"),
    );
    const contactCep = screen.getByLabelText("CEP do contato");
    fireEvent.change(contactCep, { target: { value: "09000000" } });
    fireEvent.blur(contactCep);

    await waitFor(() =>
      expect(screen.getByLabelText("Endereço do contato")).toHaveValue(
        "Rua do Contato",
      ),
    );
    expect(screen.getByLabelText("Cidade do contato")).toHaveValue(
      "city-sao-paulo",
    );
    expect(screen.getByLabelText("Estado do contato")).toHaveValue("SP");
    expect(screen.getByLabelText("País do contato")).toHaveValue(
      "country-brasil",
    );
  });
});

const storedLead = {
  id: "lead-1",
  company_name: "Empresa Carregada Ltda.",
  trade_name: "Carregada",
  tax_id: "11222333000181",
  industry_id: "industry-tecnologia",
  segment_id: "segment-enterprise",
  revenue_band: "Até R$ 10 milhões",
  employee_band: "1-50",
  street: "Rua Teste",
  street_number: "100",
  neighborhood: "Centro",
  city_id: "city-sao-paulo",
  state: "SP",
  postal_code: "01000-000",
  country_id: "country-brasil",
  lead_source_id: "lead-source-site",
  contact_same_address: 1,
  status: "Novo",
  disqualification_reason: null,
};

function mockEditFetch(
  putHandler: () => Response = () => jsonResponse(storedLead),
) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url === "/api/leads/lead-1" && !init?.method)
        return jsonResponse(storedLead);
      if (url.endsWith("/history") || url === "/api/tasks?lead_id=lead-1")
        return jsonResponse([]);
      if (url === "/api/leads/lead-1" && init?.method === "PUT")
        return putHandler();
      throw new Error(`fetch inesperado: ${url}`);
    });
}

describe("Edição de lead", () => {
  it("mantém a grade de tarefas do lead convertido em Comunicação e atualiza a linha ao encerrar", async () => {
    const convertedLead = {
      ...storedLead,
      status: "Qualificado",
      opportunity_id: "opp-1",
      converted_at: "2026-12-13T12:00:00.000Z",
    };
    const context = { type: "lead", id: convertedLead.id };
    const rows = [
      {
        id: "t2",
        subject: "Tarefa mais recente",
        status: "Agendada",
        display_status: "Atrasada",
        contact_type: "Ligar",
        scheduled_at: "2026-12-14T12:00:00.000Z",
        created_at: "2026-12-13T11:00:00.000Z",
        duration_minutes: 20,
        description: "Confirmar próximos passos",
        responsible: "Pessoa responsável",
        context,
        context_name: convertedLead.company_name,
        contact_name: "Contato fictício do lead",
      },
      {
        id: "t1",
        subject: "Tarefa anterior",
        status: "Cancelada",
        display_status: "Cancelada",
        contact_type: "WhatsApp",
        scheduled_at: "2026-12-14T14:00:00.000Z",
        created_at: "2026-12-13T10:00:00.000Z",
        context,
        context_name: convertedLead.company_name,
      },
    ];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/references")) return jsonResponse(references);
      if (url.endsWith("/history")) return jsonResponse([]);
      if (url === "/api/tasks?lead_id=lead-1") return jsonResponse(rows);
      if (url === "/api/tasks/t2" && init?.method === "PATCH") {
        rows[0].status = rows[0].display_status = "Concluída";
        return jsonResponse(rows[0]);
      }
      if (url === "/api/leads/lead-1") return jsonResponse(convertedLead);
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm leadId="lead-1" />);
    const table = await screen.findByRole("table", { name: /Tarefas do lead por criação/ });
    const grid = within(table);
    expect(grid.getAllByRole("columnheader").map((header) => header.textContent))
      .toEqual(["Tarefa", "Contexto", "Data e hora", "Status", "Ações"]);
    const [, firstRow, secondRow] = grid.getAllByRole("row");
    const [taskCell, contextCell, dateCell, statusCell, actionsCell] = within(firstRow).getAllByRole("cell");
    expect(taskCell).toHaveTextContent("Tarefa mais recente");
    expect(taskCell).toHaveTextContent("Ligar · 20 min");
    expect(taskCell).toHaveTextContent("Confirmar próximos passos");
    expect(taskCell).toHaveTextContent("Responsável: Pessoa responsável");
    expect(secondRow).toHaveTextContent("Tarefa anterior");
    expect(within(secondRow).queryByRole("button")).not.toBeInTheDocument();
    expect(contextCell).toHaveTextContent(convertedLead.company_name);
    expect(contextCell).toHaveTextContent("Contato fictício do lead");
    expect(within(contextCell).getByText("Lead")).toBeVisible();
    expect(within(contextCell).queryByText("Oportunidade")).not.toBeInTheDocument();
    const history = screen.getByLabelText("Histórico do contato");
    expect(history.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(dateCell).getByText("14/12/2026, 09:00"))
      .toHaveAttribute("datetime", "2026-12-14T12:00:00.000Z");
    expect(statusCell).toHaveTextContent("Atrasada");
    expect(within(actionsCell).getByRole("link", { name: "Editar tarefa Tarefa mais recente" }))
      .toHaveAttribute("href", "/tarefas/t2/editar");
    fireEvent.click(within(actionsCell).getByRole("button", { name: "Encerrar tarefa Tarefa mais recente" }));
    expect(await screen.findByText(/Concluída/)).toBeVisible();
    expect(screen.queryByRole("link", { name: /Editar tarefa/ })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks?lead_id=lead-1", expect.any(Object));
    expect(fetchMock).not.toHaveBeenCalledWith("/api/tasks?opportunity_id=opp-1", expect.anything());
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks/t2", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ status: "Concluída" }),
    }));
  });

  it("permite repetir a leitura e não descarta a tarefa após erro da API", async () => {
    let first = true;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/references")) return jsonResponse(references);
      if (url.endsWith("/history")) return jsonResponse([]);
      if (url === "/api/tasks?lead_id=lead-1" && first) {
        first = false;
        throw new Error();
      }
      if (url === "/api/tasks?lead_id=lead-1") return jsonResponse([]);
      if (url === "/api/tasks")
        return jsonResponse({ error: "Contexto inválido." }, 400);
      return jsonResponse(storedLead);
    });
    render(<LeadForm leadId="lead-1" />);
    fireEvent.click(await screen.findByText("Tentar novamente"));
    await screen.findByText("Nenhuma tarefa vinculada.");
    fireEvent.click(screen.getByText("Criar Tarefa"));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Assunto *"), {
      target: { value: "Revisar" },
    });
    fireEvent.change(dialog.getByLabelText(/Data e hora/), {
      target: { value: "2028-02-03T22:30" },
    });
    fireEvent.click(dialog.getByText("Salvar"));
    expect(await dialog.findByText("Contexto inválido.")).toBeVisible();
    expect(dialog.getByLabelText("Assunto *")).toHaveValue("Revisar");
  });

  it("salva apenas a fase, preserva alterações locais e impede conversão com dados não salvos", async () => {
    const fetchMock = mockEditFetch();
    render(<LeadForm leadId="lead-1" />);
    const name = await screen.findByLabelText("Razão social");
    fireEvent.change(name, { target: { value: "Rascunho" } });
    fireEvent.click(screen.getByRole("button", { name: /^Qualificando/ }));
    expect(await screen.findByText("Atual: Qualificando")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/leads/lead-1",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ status: "Qualificando" }),
      }),
    );
    expect(screen.getByRole("button", { name: /^Novo/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^Qualificado/ }));
    expect(
      screen.getByText("Criar oportunidade", { selector: "button" }),
    ).toBeDisabled();
    expect(name).toHaveValue("Rascunho");
  });

  it("mantém a fase após falha de atualização", async () => {
    mockEditFetch(() => jsonResponse({ error: "Conflito de status." }, 409));
    render(<LeadForm leadId="lead-1" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Em contato/ }));
    expect(await screen.findByText("Conflito de status.")).toBeVisible();
    expect(screen.getByText("Atual: Novo")).toBeVisible();
  });

  it("exibe passagens e motivo preservado em lead convertido com histórico parcial", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/references")) return jsonResponse(references);
      if (url.endsWith("/history"))
        return jsonResponse([
          {
            id: "1",
            event_order: 1,
            to_status: "Desqualificado",
            changed_at: "2026-01-01T02:00:00Z",
          },
          {
            id: "2",
            event_order: 2,
            from_status: "Desqualificado",
            to_status: "Qualificado",
            changed_at: "2026-01-01T03:00:00Z",
            disqualification_reason_snapshot: "Prazo",
          },
        ]);
      if (url.startsWith("/api/tasks?")) return jsonResponse([]);
      return jsonResponse({ ...storedLead, status: "Qualificado" });
    });
    render(<LeadForm leadId="lead-1" />);
    fireEvent.click(await screen.findByText("Histórico de status (2)"));
    expect(screen.getByText(/Histórico parcial/)).toBeVisible();
    expect(screen.getByText(/Motivo: Prazo/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: /Desqualificado 1 dia/ }),
    ).toBeDisabled();
    for (const button of within(
      screen.getByLabelText("Status do lead"),
    ).getAllByRole("button"))
      expect(button).toBeDisabled();
  });

  it("cria tarefa explícita, valida os campos e recarrega a lista sem alterar Comunicação", async () => {
    const rows: unknown[] = [];
    const mock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/references")) return jsonResponse(references);
        if (url.endsWith("/history")) return jsonResponse([]);
        if (url === "/api/tasks?lead_id=lead-1") return jsonResponse([...rows]);
        if (url === "/api/tasks" && init?.method === "POST") {
          rows.push({
            ...JSON.parse(String(init.body)),
            id: "t",
            status: "Agendada",
            display_status: "Agendada",
            context_name: storedLead.company_name,
          });
          return jsonResponse(rows[0], 201);
        }
        return jsonResponse(storedLead);
      });
    render(<LeadForm leadId="lead-1" />);
    await screen.findByText("Nenhuma tarefa vinculada.");
    const day = screen.getByLabelText("Data da próxima interação");
    fireEvent.change(day, { target: { value: "2028-01-01" } });
    fireEvent.click(screen.getByText("Criar Tarefa"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByLabelText("Empresa")).toHaveValue(
      storedLead.company_name,
    );
    expect(dialog.getByLabelText("Empresa")).toHaveAttribute("readonly");
    fireEvent.change(dialog.getByLabelText("Duração (minutos)"), {
      target: { value: "-2" },
    });
    fireEvent.click(dialog.getByText("Salvar"));
    expect(dialog.getAllByRole("alert")).toHaveLength(3);
    expect(rows).toHaveLength(0);
    fireEvent.change(dialog.getByLabelText("Assunto *"), {
      target: { value: "Retorno" },
    });
    fireEvent.change(dialog.getByLabelText("Tipo *"), {
      target: { value: "Ligar" },
    });
    fireEvent.change(dialog.getByLabelText(/Data e hora/), {
      target: { value: "2028-02-03T22:30" },
    });
    fireEvent.change(dialog.getByLabelText("Duração (minutos)"), {
      target: { value: "25" },
    });
    fireEvent.click(dialog.getByText("Salvar"));
    await waitFor(() =>
      expect(document.querySelector("dialog")).toHaveAttribute("data-closing"),
    );
    expect(document.querySelector("dialog")).toHaveAttribute("open");
    expect(screen.queryByText("Retorno")).toBeNull();
    fireEvent.transitionEnd(document.querySelector("dialog")!, {
      propertyName: "opacity",
    });
    expect(document.querySelector("dialog")).toBeNull();
    const grid = within(await screen.findByRole("table", { name: /Tarefas do lead/ }));
    expect(grid.getByText("Retorno")).toBeVisible();
    expect(grid.getByText("Ligar · 25 min")).toBeVisible();
    expect(grid.getByText("Agendada")).toBeVisible();
    expect(rows).toMatchObject([
      {
        context: { type: "lead", id: "lead-1" },
        scheduled_at: "2028-02-04T01:30:00.000Z",
        duration_minutes: 25,
      },
    ]);
    expect(day).toHaveValue("2028-01-01");
    fireEvent.click(screen.getByText("Criar Tarefa"));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Cancelar"));
    const closingDialog = document.querySelector("dialog")!;
    expect(closingDialog).toBeInTheDocument();
    expect(closingDialog).toHaveAttribute("open");
    expect(closingDialog).toHaveAttribute("data-closing");
    fireEvent.transitionEnd(closingDialog, { propertyName: "opacity" });
    expect(closingDialog).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      mock.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);
  });

  it("carrega o lead e preenche o formulário", async () => {
    mockEditFetch();
    render(<LeadForm leadId="lead-1" />);

    expect(screen.getByRole("status")).toHaveTextContent("Carregando lead...");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Editar lead" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Razão social")).toHaveValue(
      "Empresa Carregada Ltda.",
    );
    expect(screen.getByLabelText("Cidade")).toHaveValue("city-sao-paulo");
  });

  it("oferece apenas as transições permitidas a partir do status atual", async () => {
    mockEditFetch();
    render(<LeadForm leadId="lead-1" />);
    await screen.findByRole("heading", { level: 1, name: "Editar lead" });

    const status = screen.getByLabelText("Status do lead");
    const buttons = within(status).getAllByRole("button");
    const options = buttons.map(
      (button) => button.querySelector("strong")?.textContent,
    );

    expect(options).toEqual([
      "Novo",
      "Em contato",
      "Qualificando",
      "Reunião agendada",
      "Qualificado",
      "Desqualificado",
    ]);
    expect(buttons[0]).toBeDisabled();
    expect(buttons[0]).toHaveAttribute("aria-current", "step");
    expect(buttons[0]).toHaveClass("lead-phase--current");
    expect(buttons[0]).toHaveAttribute("title", "Novo");
    expect(buttons[1]).not.toHaveClass("lead-phase--current");
    for (const button of buttons.slice(1)) expect(button).toBeEnabled();
  });

  it("salva o formulário sem sobrescrever o status da régua", async () => {
    const fetchMock = mockEditFetch();
    render(<LeadForm leadId="lead-1" />);
    await screen.findByRole("heading", { level: 1, name: "Editar lead" });

    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/leads"));
    const put = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/leads/lead-1" && init?.method === "PUT",
    );
    const body = JSON.parse(String(put?.[1]?.body));
    expect(body).not.toHaveProperty("status");
    expect(body).not.toHaveProperty("disqualification_reason");
  });

  it("pede o motivo ao escolher Desqualificado", async () => {
    mockEditFetch();
    render(<LeadForm leadId="lead-1" />);
    await screen.findByRole("heading", { level: 1, name: "Editar lead" });

    fireEvent.click(screen.getByRole("button", { name: /^Desqualificado/ }));

    const reason = screen.getByLabelText("Motivo da desqualificação *");
    expect(reason).toBeRequired();
    expect(
      within(reason)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toContain("Prazo");
    fireEvent.change(reason, { target: { value: "Prazo" } });
    fireEvent.click(screen.getByText("Confirmar desqualificação"));
    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    expect(
      await screen.findByText("Atual: Desqualificado · Motivo: Prazo"),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /^Qualificado/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Cancelar"));
    expect(
      screen.getByText("Atual: Desqualificado · Motivo: Prazo"),
    ).toBeVisible();
  });

  it("mostra o erro quando o lead não carrega", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url === "/api/leads/lead-1" && !init?.method)
        return jsonResponse({ error: "Lead não encontrado." }, 404);
      throw new Error(`fetch inesperado: ${url}`);
    });

    render(<LeadForm leadId="lead-1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Lead não encontrado.",
    );
  });
});

describe("Conversão do lead", () => {
  it("abre o modal pela régua em Em contato e envia a oportunidade", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/leads/references" && !init?.method)
          return jsonResponse(references);
        if (url === "/api/leads/lead-1" && !init?.method)
          return jsonResponse({ ...storedLead, status: "Em contato" });
        if (url.endsWith("/history") || url.startsWith("/api/tasks?"))
          return jsonResponse([]);
        if (url === "/api/leads/lead-1/convert" && init?.method === "POST")
          return jsonResponse(
            {
              company_id: "client-1",
              contact_id: "contact-1",
              opportunity_id: "opp-1",
            },
            201,
          );
        throw new Error(`fetch inesperado: ${url}`);
      });
    render(<LeadForm leadId="lead-1" />);

    fireEvent.click(
      await screen.findByRole("button", { name: /^Qualificado/ }),
    );
    expect(
      await screen.findByRole("heading", { name: "Criar oportunidade" }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Oportunidade ERP" },
    });
    fireEvent.change(screen.getByLabelText("Valor (R$)"), {
      target: { value: "250000.00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));

    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/oportunidades"));

    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/leads/lead-1/convert" && init?.method === "POST",
    );
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      name: "Oportunidade ERP",
      value: "250000.00",
      project_hours: "",
    });
  });

  it("não mostra a seção de conversão em Novo", async () => {
    mockEditFetch();
    render(<LeadForm leadId="lead-1" />);
    await screen.findByRole("heading", { level: 1, name: "Editar lead" });

    expect(
      screen.queryByRole("heading", { name: "Criar oportunidade" }),
    ).not.toBeInTheDocument();
  });

  it("exibe o erro da conversão", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url === "/api/leads/lead-1" && !init?.method)
        return jsonResponse({ ...storedLead, status: "Qualificando" });
      if (url.endsWith("/history") || url.startsWith("/api/tasks?"))
        return jsonResponse([]);
      if (url === "/api/leads/lead-1/convert" && init?.method === "POST")
        return jsonResponse(
          { error: "O lead não pode mais ser convertido." },
          409,
        );
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm leadId="lead-1" />);

    fireEvent.click(
      await screen.findByRole("button", { name: /^Qualificado/ }),
    );
    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Oportunidade" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O lead não pode mais ser convertido.",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("exige apenas o nome no modal e mantém valor e horas vazios na conversão", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/leads/references" && !init?.method)
          return jsonResponse(references);
        if (url === "/api/leads/lead-1" && !init?.method)
          return jsonResponse({ ...storedLead, status: "Novo" });
        if (url.endsWith("/history") || url.startsWith("/api/tasks?"))
          return jsonResponse([]);
        if (url === "/api/leads/lead-1/convert" && init?.method === "POST")
          return jsonResponse({ opportunity_id: "opp-1" }, 201);
        throw new Error(`fetch inesperado: ${url}`);
      });
    render(<LeadForm leadId="lead-1" />);
    fireEvent.click(
      await screen.findByRole("button", { name: /^Qualificado/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));
    expect(
      await screen.findByText("Informe o nome da oportunidade."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/leads/lead-1/convert",
      expect.anything(),
    );
    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Projeto" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));
    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/oportunidades"));
    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/leads/lead-1/convert" && init?.method === "POST",
    );
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      name: "Projeto",
      value: "",
      project_hours: "",
    });
  });
});

describe("Máscara de valores monetários", () => {
  it("formata o budget enquanto digita e envia o decimal canônico", async () => {
    const fetchMock = mockFetch();
    render(<LeadForm />);
    await screen.findByRole("option", { name: "Tecnologia" });

    const budget = screen.getByLabelText("Budget do projeto (R$)");
    fireEvent.change(budget, { target: { value: "123456" } });
    expect(budget).toHaveValue("1.234,56");

    fireEvent.submit(document.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/leads"));

    const post = fetchMock.mock.calls.find(
      ([url, init]) => String(url) === "/api/leads" && init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body)).budget).toBe("1234.56");
  });

  it("mostra o budget gravado já formatado ao editar", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/leads/references" && !init?.method)
        return jsonResponse(references);
      if (url === "/api/leads/lead-1" && !init?.method)
        return jsonResponse({ ...storedLead, budget: "250000.00" });
      throw new Error(`fetch inesperado: ${url}`);
    });
    render(<LeadForm leadId="lead-1" />);

    await screen.findByRole("heading", { level: 1, name: "Editar lead" });
    expect(screen.getByLabelText("Budget do projeto (R$)")).toHaveValue(
      "250.000,00",
    );
  });

  it("envia o valor da oportunidade como decimal canônico", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/leads/references" && !init?.method)
          return jsonResponse(references);
        if (url === "/api/leads/lead-1" && !init?.method)
          return jsonResponse({ ...storedLead, status: "Qualificando" });
        if (url.endsWith("/history") || url.startsWith("/api/tasks?"))
          return jsonResponse([]);
        if (url === "/api/leads/lead-1/convert" && init?.method === "POST")
          return jsonResponse({ opportunity_id: "opp-1" }, 201);
        throw new Error(`fetch inesperado: ${url}`);
      });
    render(<LeadForm leadId="lead-1" />);

    fireEvent.click(
      await screen.findByRole("button", { name: /^Qualificado/ }),
    );
    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Oportunidade ERP" },
    });
    fireEvent.change(screen.getByLabelText("Valor (R$)"), {
      target: { value: "25000000" },
    });
    expect(screen.getByLabelText("Valor (R$)")).toHaveValue("250.000,00");

    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));

    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/oportunidades"));
    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/leads/lead-1/convert" && init?.method === "POST",
    );
    expect(JSON.parse(String(call?.[1]?.body)).value).toBe("250000.00");
  });
});
