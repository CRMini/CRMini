import { describe, expect, it } from "vitest";
import { parseTaskContext, validateTask } from "./task-validation";

const validTask = {
  contact_type: "email",
  subject: "Retornar proposta",
  scheduled_at: "2026-10-09T14:00:00-03:00",
  company_id: "client-id",
  contact_id: "contact-id",
};

describe("validateTask", () => {
  it.each(["email", "telefone", "compromisso"])(
    "aceita o tipo %s",
    (contact_type) => {
      expect(validateTask({ ...validTask, contact_type })).toBeNull();
    },
  );

  it("aceita descrição ausente ou opcional dentro do limite", () => {
    expect(validateTask(validTask)).toBeNull();
    expect(validateTask({ ...validTask, description: "" })).toBeNull();
    expect(
      validateTask({ ...validTask, description: "x".repeat(5000) }),
    ).toBeNull();
  });

  it("aceita empresa sem contato e os quatro contextos explícitos", () => {
    expect(
      validateTask({
        contact_type: "email",
        subject: "Tarefa válida",
        scheduled_at: "2026-10-09T14:00:00-03:00",
        context: { type: "company", id: "company-id" },
      }),
    ).toBeNull();

    for (const context of [
      { type: "company", id: "company-id" },
      { type: "contact", id: "contact-id" },
      { type: "opportunity", id: "opportunity-id" },
      { type: "lead", id: "lead-id" },
    ]) {
      expect(
        parseTaskContext({
          context,
          contact_type: "email",
          subject: "Tarefa válida",
          scheduled_at: "2026-10-09T14:00:00-03:00",
        }),
      ).toEqual({ context, relatedContactId: null });
    }
  });

  it("aceita contato relacionado opcional somente em contexto company", () => {
    expect(
      parseTaskContext({
        context: { type: "company", id: "company-id" },
        related_contact_id: "contact-id",
      }),
    ).toEqual({
      context: { type: "company", id: "company-id" },
      relatedContactId: "contact-id",
    });
  });

  it.each([
    ["contato legado sem empresa", { contact_id: "contact-id" }],
    ["contato legado inválido", { ...validTask, contact_id: 7 }],
    ["contexto desconhecido", { context: { type: "event", id: "event-id" } }],
    ["id de contexto ausente", { context: { type: "lead", id: " " } }],
    [
      "contexto misturado com payload legado",
      {
        context: { type: "company", id: "company-id" },
        company_id: "company-id",
      },
    ],
    [
      "contato relacionado fora de empresa",
      {
        context: { type: "lead", id: "lead-id" },
        related_contact_id: "contact-id",
      },
    ],
  ])("rejeita %s", (_label, body) => {
    expect(parseTaskContext(body)).toBeNull();
  });

  it.each([
    ["tipo desconhecido", { contact_type: "fax" }],
    ["assunto não textual", { subject: 7 }],
    ["assunto vazio", { subject: "  " }],
    ["assunto acima do limite", { subject: "x".repeat(201) }],
    ["cliente ausente", { company_id: null }],
    ["contato ausente", { contact_id: undefined }],
    ["data sem fuso", { scheduled_at: "2026-10-09T14:00" }],
    ["data impossível", { scheduled_at: "2026-02-30T14:00:00Z" }],
    ["descrição de tipo inválido", { description: 5 }],
    ["descrição acima do limite", { description: "x".repeat(5001) }],
  ] as const)("rejeita %s", (_case, change) => {
    expect(validateTask({ ...validTask, ...change })).not.toBeNull();
  });
});
