import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OpportunityOptionField from "./opportunity-option-field";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("OpportunityOptionField", () => {
  it("permite selecionar opção existente sem cadastrar novamente", () => {
    const onCreated = vi.fn();
    render(<OpportunityOptionField label="Tecnologia" name="technology" initialValue="" options={["Tecnologia A"]} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Tecnologia"), { target: { value: "Tecnologia A" } });
    expect(screen.getByLabelText("Tecnologia")).toHaveValue("Tecnologia A");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("exibe validação e falha de gravação no campo, preservando o texto digitado", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false, status: 500, json: async () => ({ error: "Não foi possível salvar a opção." }),
    } as Response);
    render(<OpportunityOptionField label="Tecnologia" name="technology" initialValue="" options={[]} onCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Adicionar opção" }));
    const input = screen.getByRole("textbox", { name: "Nova opção para Tecnologia" });
    fireEvent.click(screen.getByRole("button", { name: "Salvar opção" }));
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Informe uma opção de até 80 caracteres.");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Tecnologia nova" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar opção" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível salvar a opção."));
    expect(input).toHaveValue("Tecnologia nova");
    expect(input).toHaveAttribute("aria-describedby", screen.getByRole("alert").id);
  });
});
