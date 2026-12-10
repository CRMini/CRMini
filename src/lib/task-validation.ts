import type { TaskContext } from "@/lib/repositories/contracts";

const types = ["email", "telefone", "compromisso"] as const;
const contextTypes = ["company", "contact", "opportunity", "lead"] as const;
const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

export type TaskContactType = (typeof types)[number];
export type TaskContextType = (typeof contextTypes)[number];
export type TaskValidationInput = Record<string, unknown>;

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
  const normalizedDate = parsedDate.toISOString().slice(0, 10);

  if (normalizedDate !== date) {
    return false;
  }

  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp);
}

export function validateTask(body: TaskValidationInput): string | null {
  if (!types.includes(String(body.contact_type) as TaskContactType)) {
    return "Tipo de contato inválido.";
  }

  if (
    typeof body.subject !== "string" ||
    !body.subject.trim() ||
    body.subject.length > 200
  ) {
    return "Informe um assunto (até 200 caracteres).";
  }

  if (!parseTaskContext(body)) {
    return hasOwn(body, "context")
      ? "Informe um contexto válido."
      : "Informe empresa e contato.";
  }

  if (!isValidTimestamp(body.scheduled_at)) {
    return "Informe uma data e hora válidas.";
  }

  if (body.description != null && typeof body.description !== "string") {
    return "Descrição inválida.";
  }

  if (typeof body.description === "string" && body.description.length > 5000) {
    return "Descrição muito longa.";
  }

  return null;
}
