import type { TaskContext } from "@/lib/repositories/contracts";

// Tipos de atividade aceitos em entrada nova. Os tipos legados
// (email/telefone/compromisso) continuam válidos no schema para as linhas
// históricas, mas não são aceitos em cadastro ou edição.
const types = ["Tarefa", "Ligar", "Reunião", "Almoço", "Visita", "WhatsApp"] as const;
const contextTypes = ["company", "contact", "opportunity", "lead"] as const;
const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Status persistidos de tarefa. `Atrasada` nunca é gravada. */
export const TASK_STATUSES = ["Agendada", "Concluída", "Cancelada"] as const;
/** Status persistidos mais o estado derivado `Atrasada`. */
export const TASK_DISPLAY_STATUSES = [
  "Agendada",
  "Concluída",
  "Cancelada",
  "Atrasada",
] as const;

export type TaskContactType = (typeof types)[number];
export type TaskContextType = (typeof contextTypes)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskDisplayStatus = (typeof TASK_DISPLAY_STATUSES)[number];
export type TaskValidationInput = Record<string, unknown>;

/** Tipos novos aceitos pela API, na ordem exibida na interface. */
export const TASK_CONTACT_TYPES = types;

/** Resultado da leitura do contexto e do contato relacionado opcional. */
export type ParsedTaskContext = {
  context: TaskContext;
  relatedContactId: string | null;
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function hasOwn(body: TaskValidationInput, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

/**
 * Lê o contexto da tarefa a partir do corpo.
 *
 * Aceita o contexto explícito `{ type, id }` (exatamente esses dois campos) ou
 * o payload legado `company_id` com `contact_id` opcional. Rejeita contexto
 * misturado com campos legados, tipo desconhecido, formato inválido e
 * `related_contact_id` fora do contexto `company`.
 */
export function parseTaskContext(
  body: TaskValidationInput,
): ParsedTaskContext | null {
  const hasContext = hasOwn(body, "context");
  const hasCompany = hasOwn(body, "company_id");
  const hasContact = hasOwn(body, "contact_id");
  const hasRelated = hasOwn(body, "related_contact_id");

  // Contexto explícito e campos legados não podem coexistir.
  if (hasContext && (hasCompany || hasContact)) return null;

  if (hasContext) {
    const context = body.context;
    if (!context || typeof context !== "object" || Array.isArray(context)) {
      return null;
    }

    const value = context as Record<string, unknown>;
    const { type, id, ...rest } = value;
    if (Object.keys(rest).length !== 0) return null;
    if (!contextTypes.includes(type as TaskContextType)) return null;
    if (!isNonEmptyString(id)) return null;

    const parsed: TaskContext = { type: type as TaskContextType, id };
    if (hasRelated) {
      if (parsed.type !== "company") return null;
      if (!isNonEmptyString(body.related_contact_id)) return null;
      return { context: parsed, relatedContactId: body.related_contact_id };
    }
    return { context: parsed, relatedContactId: null };
  }

  // `related_contact_id` só faz sentido junto do contexto explícito `company`;
  // no payload legado o contato é representado por `contact_id`.
  if (hasRelated) return null;

  if (hasCompany || hasContact) {
    if (!isNonEmptyString(body.company_id)) return null;
    if (hasContact && !isNonEmptyString(body.contact_id)) return null;
    return {
      context: { type: "company", id: body.company_id },
      relatedContactId: body.contact_id as string | undefined ?? null,
    };
  }

  return null;
}

function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const hasIsoTimestampFormat = isoTimestampPattern.test(value);

  if (!hasIsoTimestampFormat) {
    return false;
  }

  const date = value.slice(0, 10);
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsedDate.getTime())) return false;
  const normalizedDate = parsedDate.toISOString().slice(0, 10);

  if (normalizedDate !== date) {
    return false;
  }

  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp);
}

/**
 * A duração é opcional; quando informada precisa ser um inteiro de minutos
 * maior que zero. Ausência, `null` e string vazia significam "sem duração".
 */
function isValidDuration(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" && value.trim() === "") return true;

  const minutes = typeof value === "string" ? Number(value.trim()) : value;

  return (
    typeof minutes === "number" &&
    Number.isFinite(minutes) &&
    Number.isInteger(minutes) &&
    minutes > 0
  );
}

function validateContactType(body: TaskValidationInput): string | null {
  if (!types.includes(String(body.contact_type) as TaskContactType)) {
    return "Tipo de contato inválido.";
  }
  return null;
}

function validateSubject(body: TaskValidationInput): string | null {
  if (
    typeof body.subject !== "string" ||
    !body.subject.trim() ||
    body.subject.length > 200
  ) {
    return "Informe um assunto (até 200 caracteres).";
  }
  return null;
}

function validateSchedule(body: TaskValidationInput): string | null {
  if (!isValidTimestamp(body.scheduled_at)) {
    return "Informe uma data e hora válidas.";
  }
  return null;
}

function validateDescription(body: TaskValidationInput): string | null {
  if (body.description != null && typeof body.description !== "string") {
    return "Descrição inválida.";
  }

  if (typeof body.description === "string" && body.description.length > 5000) {
    return "Descrição muito longa.";
  }

  return null;
}

function validateDuration(body: TaskValidationInput): string | null {
  if (!isValidDuration(body.duration_minutes)) {
    return "Duração inválida.";
  }
  return null;
}

function validateResponsible(body: TaskValidationInput): string | null {
  const value = body.responsible;
  if (value != null && (typeof value !== "string" || value.length > 200)) {
    return "Informe um responsável com até 200 caracteres.";
  }
  return null;
}

export function validateTask(body: TaskValidationInput): string | null {
  return (
    validateContactType(body) ??
    validateSubject(body) ??
    (parseTaskContext(body)
      ? null
      : hasOwn(body, "context")
        ? "Informe um contexto válido."
        : "Informe empresa e contato.") ??
    validateSchedule(body) ??
    validateDescription(body) ??
    validateResponsible(body) ??
    validateDuration(body)
  );
}

/**
 * Valida os campos editáveis de uma tarefa existente. O contexto não faz parte
 * da edição: ele é preservado pelo repositório e por isso não é exigido aqui.
 */
export function validateTaskUpdate(body: TaskValidationInput): string | null {
  return (
    validateContactType(body) ??
    validateSubject(body) ??
    validateSchedule(body) ??
    validateDescription(body) ??
    validateResponsible(body) ??
    validateDuration(body)
  );
}
