import { describe, expect, it } from "vitest";
import {
  hasAmbiguousClientFields,
  toClientFields,
  toCompanyFields,
} from "./client-compat";

describe("client/company field compatibility", () => {
  it("converte recursivamente os aliases client_id e clientId para campos de empresa", () => {
    expect(
      toCompanyFields({
        client_id: "client-1",
        profile: { clientId: "client-2" },
        entries: [
          { client_id: "client-3" },
          { nested: [{ clientId: "client-4" }] },
        ],
      }),
    ).toEqual({
      company_id: "client-1",
      profile: { companyId: "client-2" },
      entries: [
        { company_id: "client-3" },
        { nested: [{ companyId: "client-4" }] },
      ],
    });
  });

  it("converte recursivamente os aliases company_id e companyId para campos de cliente", () => {
    expect(
      toClientFields({
        company_id: "company-1",
        profile: { companyId: "company-2" },
        entries: [
          { company_id: "company-3" },
          { nested: [{ companyId: "company-4" }] },
        ],
      }),
    ).toEqual({
      client_id: "company-1",
      profile: { clientId: "company-2" },
      entries: [
        { client_id: "company-3" },
        { nested: [{ clientId: "company-4" }] },
      ],
    });
  });

  it.each([
    ["snake_case", "client_id", "company_id"],
    ["camelCase", "clientId", "companyId"],
  ])(
    "mantém o valor ao normalizar aliases iguais em %s",
    (_style, legacy, canonical) => {
      const input = {
        [legacy]: "same-id",
        [canonical]: "same-id",
      };

      expect(hasAmbiguousClientFields(input)).toBe(false);
      expect(toCompanyFields(input)).toEqual({ [canonical]: "same-id" });
      expect(toClientFields(input)).toEqual({ [legacy]: "same-id" });
    },
  );

  it.each([
    ["client_id", "companyId"],
    ["clientId", "company_id"],
  ])(
    "detecta conflito entre aliases cruzados %s e %s e impede conversão",
    (legacy, crossedCanonical) => {
      const conflict = {
        [legacy]: "client-1",
        [crossedCanonical]: "company-2",
      };

      expect(hasAmbiguousClientFields(conflict)).toBe(true);
      expect(() => toCompanyFields(conflict)).toThrow(
        "Ambiguous client/company field values",
      );
      expect(() => toClientFields(conflict)).toThrow(
        "Ambiguous client/company field values",
      );
    },
  );

  it("detecta conflito cruzado dentro de objetos e arrays aninhados", () => {
    const nestedConflict = {
      attributes: [
        { metadata: { client_id: "client-1", companyId: "company-2" } },
      ],
    };

    expect(hasAmbiguousClientFields(nestedConflict)).toBe(true);
    expect(() => toCompanyFields(nestedConflict)).toThrow(
      "Ambiguous client/company field values",
    );
    expect(() => toClientFields(nestedConflict)).toThrow(
      "Ambiguous client/company field values",
    );
  });
});
