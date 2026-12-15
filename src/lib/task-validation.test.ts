import { describe, expect, it } from "vitest";
import {
  TASK_CONTACT_TYPES,
  parseTaskContext,
  validateTask,
  validateTaskUpdate,
} from "./task-validation";

const validTask = {
  contact_type: "Tarefa",
  subject: "Retornar proposta",
  scheduled_at: "2026-10-09T14:00:00-03:00",
  company_id: "client-id",
  contact_id: "contact-id",
};

describe("validateTask", () => {
  it("aceita responsável opcional e respeita o limite do texto", () => {
    expect(validateTask({ ...validTask, responsible: null })).toBeNull();
    expect(validateTask({ ...validTask, responsible: "x".repeat(200) })).toBeNull();
    expect(validateTask({ ...validTask, responsible: "x".repeat(201) })).toBe("Informe um responsável com até 200 caracteres.");
  });

  it("rejeita mês inexistente sem lançar exceção", () => {
    expect(validateTask({ ...validTask, scheduled_at: "2026-13-09T14:00:00-03:00" }))
      .toBe("Informe uma data e hora válidas.");
  });
  it.each([...TASK_CONTACT_TYPES])("aceita o tipo %s", (contact_type) => {
    expect(validateTask({ ...validTask, contact_type })).toBeNull();
  });

  it.each(["email", "telefone", "compromisso"])(
    "rejeita o tipo legado %s em entrada nova",
    (contact_type) => {
      expect(validateTask({ ...validTask, contact_type })).toBe(
        "Tipo de contato inválido.",
      );
    },
  );

  it("aceita duração ausente, vazia ou inteira positiva", () => {
    expect(validateTask(validTask)).toBeNull();
    expect(validateTask({ ...validTask, duration_minutes: null })).toBeNull();
    expect(validateTask({ ...validTask, duration_minutes: 30 })).toBeNull();
    expect(
      validateTask({ ...validTask, duration_minutes: "45" }),
    ).toBeNull();
    expect(
      validateTask({ ...validTask, duration_minutes: "  " }),
    ).toBeNull();
  });

  it.each([
    ["zero", 0],
    ["negativa", -5],
    ["fracionária", 1.5],
    ["NaN", Number.NaN],
    ["texto", "abc"],
    ["objeto", {}],
    ["lista", []],
  ])("rejeita a duração %s com a mensagem de duração", (_label, duration) => {
    expect(validateTask({ ...validTask, duration_minutes: duration })).toBe(
      "Duração inválida.",
    );
  });

  it("valida a duração depois do agendamento", () => {
    expect(
      validateTask({
        ...validTask,
        scheduled_at: "não é data",
        duration_minutes: 0,
      }),
    ).toBe("Informe uma data e hora válidas.");
  });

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
        contact_type: "Tarefa",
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
          contact_type: "Tarefa",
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

describe("validateTaskUpdate", () => {
  const editableFields = {
    contact_type: "WhatsApp",
    subject: "Retornar proposta",
    scheduled_at: "2026-10-09T14:00:00-03:00",
  };

  it("valida os campos editáveis sem exigir contexto", () => {
    expect(validateTaskUpdate(editableFields)).toBeNull();
    expect(
      validateTaskUpdate({ ...editableFields, description: "Detalhes" }),
    ).toBeNull();
    expect(
      validateTaskUpdate({ ...editableFields, duration_minutes: 30 }),
    ).toBeNull();
    expect(
      validateTaskUpdate({ ...editableFields, duration_minutes: null }),
    ).toBeNull();
  });

  it.each([
    ["tipo legado", { contact_type: "email" }, "Tipo de contato inválido."],
    [
      "assunto vazio",
      { subject: "  " },
      "Informe um assunto (até 200 caracteres).",
    ],
    [
      "data inválida",
      { scheduled_at: "amanhã" },
      "Informe uma data e hora válidas.",
    ],
    ["duração inválida", { duration_minutes: 0 }, "Duração inválida."],
    ["descrição longa", { description: "x".repeat(5001) }, "Descrição muito longa."],
  ])("rejeita %s com a mesma mensagem do cadastro", (_label, change, message) => {
    expect(validateTaskUpdate({ ...editableFields, ...change })).toBe(message);
  });

  it("mantém a ordem das mensagens de erro do cadastro", () => {
    expect(
      validateTaskUpdate({
        contact_type: "email",
        subject: "  ",
        scheduled_at: "amanhã",
        duration_minutes: -1,
      }),
    ).toBe("Tipo de contato inválido.");
    expect(
      validateTaskUpdate({
        ...editableFields,
        scheduled_at: "amanhã",
        duration_minutes: -1,
      }),
    ).toBe("Informe uma data e hora válidas.");
  });
});
