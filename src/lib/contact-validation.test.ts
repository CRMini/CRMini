import { describe, expect, it } from "vitest";
import { validateContactInput } from "./contact-validation";
import { contactAddress, contactPreferences } from "./contact-preferences";

describe("validação de contatos", () => {
  it("exige nome e exatamente um vínculo na criação", () => {
    expect(validateContactInput({ full_name: " " }, true)).toBe("Informe o nome do contato.");
    expect(validateContactInput({ full_name: "Ana" }, true)).toBe("Selecione uma empresa.");
    expect(validateContactInput({ full_name: "Ana", lead_id: "l", company_id: "c" }, true))
      .toBe("Selecione apenas um Lead ou uma Empresa.");
    expect(validateContactInput({ full_name: "Ana", lead_id: "l" }, true)).toBeNull();
    expect(validateContactInput({ full_name: "Ana", company_id: "c" }, true)).toBeNull();
  });

  it("rejeita alteração de vínculo, datas inválidas e flags de consentimento ambíguas", () => {
    expect(validateContactInput({ full_name: "Ana", lead_id: "l" }, false))
      .toBe("Não é possível alterar o vínculo do contato.");
    expect(validateContactInput({ full_name: "Ana", do_not_send: "false" }, false))
      .toBe("Preferência de envio inválida.");
    expect(validateContactInput({ full_name: "Ana", birthday: "2026-02-30" }, false))
      .toBe("Aniversário inválido.");
    expect(validateContactInput({ full_name: "Ana", address_mode: "other" }, false))
      .toBe("Modo de endereço inválido.");
    expect(validateContactInput({ full_name: "Ana", owner_name: "a".repeat(81) }, false))
      .toBe("Proprietário inválido (até 80 caracteres).");
    expect(validateContactInput({ full_name: "Ana", birthday: "2000-02-29" }, false)).toBeNull();
  });

  it("preserva opt-out por padrão e endereço próprio ao herdar Matriz", () => {
    expect(contactPreferences({})).toEqual({ owner_name: null, do_not_send: 1, address_mode: "own" });
    expect(contactPreferences({ owner_name: " Ana ", do_not_send: false, address_mode: "headquarters" }))
      .toEqual({ owner_name: "Ana", do_not_send: 0, address_mode: "headquarters" });
    expect(contactPreferences({ do_not_send: "false" }).do_not_send).toBe(1);
    const own = { address_mode: "own", street: "Rua própria", headquarters_street: "Rua Matriz" };
    expect(contactAddress(own)).toEqual(own);
    expect(contactAddress({ ...own, address_mode: "headquarters" }))
      .toMatchObject({ street: "Rua Matriz", own_street: "Rua própria" });
  });
});
