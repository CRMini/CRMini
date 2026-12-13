import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LeadStatusDialog from "./lead-status-dialog";

const { push, refresh } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

const lead = { id: "lead-1", company_name: "Empresa Teste" };
const ok = (body = {}) => ({ ok: true, json: async () => body }) as Response;
const fail = (error: string) =>
  ({ ok: false, json: async () => ({ error }) }) as Response;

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
  push.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

function open(target: "Qualificado" | "Desqualificado" = "Qualificado") {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(
    <LeadStatusDialog
      lead={lead}
      target={target}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  return { onClose, onSaved };
}

describe("diálogo de status do Lead", () => {
  it("abre o formulário de qualificação em blocos sequenciais da cascata", () => {
    open();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveClass("lead-status-dialog");
    const form = dialog.querySelector("form")!;
    expect(
      Array.from(form.children)
        .slice(0, 4)
        .map((element) => element.tagName),
    ).toEqual(["H2", "P", "P", "DIV"]);
    expect(form.children[3]).toHaveClass("form-grid");
  });

  it("valida nome e horas sem gravar nem apagar os valores", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok());
    open();
    fireEvent.change(screen.getByLabelText("Horas de projeto"), {
      target: { value: "-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));
    expect(screen.getByLabelText("Nome da oportunidade *")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Horas de projeto")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Horas de projeto")).toHaveValue("-1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mantém o formulário após erro de servidor e converte pelo endpoint próprio ao corrigir", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(fail("Informe o nome da oportunidade."))
      .mockResolvedValueOnce(ok({ opportunity_id: "opp-1" }));
    const { onSaved } = open();
    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Projeto Teste" },
    });
    fireEvent.change(screen.getByLabelText("Valor (R$)"), {
      target: { value: "123456" },
    });
    fireEvent.change(screen.getByLabelText("Horas de projeto"), {
      target: { value: "160" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));
    await screen.findByText("Informe o nome da oportunidade.");
    expect(screen.getByLabelText("Nome da oportunidade *")).toHaveValue(
      "Projeto Teste",
    );
    expect(screen.getByLabelText("Horas de projeto")).toHaveValue("160");
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));
    await vi.waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    expect(screen.getByRole("dialog")).toHaveAttribute("open");
    expect(onSaved).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog", { hidden: true })).not.toHaveAttribute(
      "open",
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/leads/lead-1/convert",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          name: "Projeto Teste",
          value: "1234.56",
          project_hours: "160",
        }),
      }),
    );
    expect(push).toHaveBeenCalledWith("/oportunidades");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([
    "O campo project_hours deve ser um número não negativo.",
    "O campo value deve ser um número não negativo.",
    "Não foi possível converter o lead.",
  ])("preserva dados após %s", async (message) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(fail(message));
    open();
    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Teste" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar oportunidade" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Nome da oportunidade *")).toHaveValue(
      "Teste",
    );
  });

  it("exige um dos sete motivos e salva apenas status e motivo", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok());
    const { onSaved } = open("Desqualificado");
    const select = screen.getByLabelText("Motivo da desqualificação *");
    expect(within(select).getAllByRole("option")).toHaveLength(8);
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar desqualificação" }),
    );
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "Prazo" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar desqualificação" }),
    );
    await vi.waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    expect(screen.getByRole("dialog")).toHaveAttribute("open");
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog", { hidden: true })).not.toHaveAttribute(
      "open",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/leads/lead-1",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          status: "Desqualificado",
          disqualification_reason: "Prazo",
        }),
      }),
    );
  });

  it("apresenta erro de motivo junto ao campo sem perder a seleção", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      fail("Motivo de desqualificação inválido."),
    );
    open("Desqualificado");
    const select = screen.getByLabelText("Motivo da desqualificação *");
    fireEvent.change(select, { target: { value: "Prazo" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar desqualificação" }),
    );
    expect(await screen.findByRole("alert")).toHaveClass("form-field-error");
    expect(select).toHaveValue("Prazo");
  });

  it("cancela por botão ou Escape somente depois da saída, sem persistir", () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok());
    const { onClose } = open();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAttribute("data-closing");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.transitionEnd(dialog, { propertyName: "transform" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.transitionEnd(dialog, { propertyName: "opacity" });
    expect(dialog).not.toHaveAttribute("open");
    expect(onClose).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Escape preserva o fechamento nativo até completar a transição", () => {
    const { onClose } = open();
    const dialog = screen.getByRole("dialog");
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAttribute("data-closing");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.transitionEnd(dialog, { propertyName: "opacity" });
    expect(dialog).not.toHaveAttribute("open");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("impede duplo envio e cancelamento durante a gravação", async () => {
    let resolve!: (value: Response) => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { onClose, onSaved } = open();
    fireEvent.change(screen.getByLabelText("Nome da oportunidade *"), {
      target: { value: "Teste" },
    });
    const form = screen
      .getByRole("button", { name: "Criar oportunidade" })
      .closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent(screen.getByRole("dialog"), new Event("cancel"));
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    resolve(ok());
    await vi.waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveAttribute("data-closing"),
    );
    expect(screen.getByRole("dialog")).toHaveAttribute("open");
    fireEvent.transitionEnd(screen.getByRole("dialog"), {
      propertyName: "opacity",
    });
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });
});
