import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadTaskDialog } from "./lead-tasks";

const lead = {
  id: "lead-1",
  company_name: "Empresa Teste",
  created_at: "2026-01-01T00:00:00Z",
  status: "Novo" as const,
  disqualification_reason: null,
};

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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("diálogo de tarefa do Lead", () => {
  it("envia tarefa em contexto de empresa sem alterar o nome readonly", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);
    render(<LeadTaskDialog company={{ id: "c1", company_name: "Empresa Teste" }} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByLabelText("Empresa")).toHaveValue("Empresa Teste");
    fireEvent.change(screen.getByLabelText("Assunto *"), { target: { value: "Retorno" } });
    fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "  Responsável teste  " } });
    fireEvent.change(screen.getByLabelText("Data e hora da interação (São Paulo) *"), { target: { value: "2026-12-14T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      context: { type: "company", id: "c1" },
      responsible: "Responsável teste",
    });
  });

  it("abre em modal e separa os blocos na ordem usada pela cascata visual", () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    render(<LeadTaskDialog lead={lead} onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    expect(showModal).toHaveBeenCalledOnce();
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveClass("lead-status-dialog");
    const form = dialog.querySelector("form")!;
    expect(
      Array.from(form.children).map((element) => element.className),
    ).toEqual(["", "form-grid", "form-grid", "lead-conversion-actions"]);
    expect(
      within(form.children[1] as HTMLElement).getByLabelText("Empresa"),
    ).toHaveAttribute("readonly");
    expect(
      within(form.children[2] as HTMLElement).getByLabelText("Assunto *"),
    ).toBeInTheDocument();
  });

  it("cancela por Escape após o fade-out e devolve foco ao gatilho", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const onClose = vi.fn();
    const view = render(
      <LeadTaskDialog lead={lead} onClose={onClose} onSaved={vi.fn()} />,
    );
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
    view.unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});
