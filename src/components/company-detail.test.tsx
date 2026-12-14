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

  it("exibe tarefas contextuais e permite iniciar agendamento pela empresa", async () => {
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
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url === "/api/tasks?company_id=client-1")
          return jsonResponse([
            {
              id: "t1",
              subject: "Ligar",
              display_status: "Agendada",
              scheduled_at: "2026-12-14T12:00:00.000Z",
            },
          ]);
        if (url.startsWith("/api/events")) return jsonResponse([]);
        if (url.startsWith("/api/opportunities")) return jsonResponse([]);
        return jsonResponse(savedCompany());
      });
    render(<CompanyDetail id="client-1" />);
    expect(await screen.findByText("Ligar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Tarefas" }));
    expect(screen.getByRole("tabpanel", { name: "Tarefas" })).toHaveTextContent(
      "Ligar",
    );
    expect(
      screen.getByRole("link", { name: "Editar tarefa Ligar" }),
    ).toHaveAttribute("href", "/tarefas/t1/editar");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tasks?company_id=client-1",
      expect.any(Object),
    );
    const create = screen.getByRole("button", { name: "Criar Tarefa" });
    create.click();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Empresa")).toHaveValue("Aurora Tecnologia");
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
