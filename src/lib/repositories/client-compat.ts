/**
 * Translates the established HTTP field name `client_id` to the canonical
 * persistence field `company_id` and back at the public repository boundary.
 */
const linkFieldPairs = [
  ["client_id", "company_id"],
  ["clientId", "companyId"],
] as const;

const clientFieldVariants = [
  "client_id",
  "clientId",
  "company_id",
  "companyId",
] as const;

export function hasAmbiguousClientFields(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasAmbiguousClientFields);
  if (!value || typeof value !== "object") return false;

  const record = value as Record<string, unknown>;
  const presentVariants = clientFieldVariants.filter((field) =>
    Object.prototype.hasOwnProperty.call(record, field),
  );
  const firstVariant = presentVariants[0];
  if (
    firstVariant !== undefined &&
    presentVariants.some(
      (field) => record[field] !== record[firstVariant],
    )
  ) {
    return true;
  }

  return Object.values(record).some(hasAmbiguousClientFields);
}

function convertFields<T>(
  value: T,
  direction: "company" | "client",
): T {
  if (Array.isArray(value))
    return value.map((item) => convertFields(item, direction)) as T;
  if (!value || typeof value !== "object") return value;

  const record = { ...(value as Record<string, unknown>) };
  for (const [legacy, canonical] of linkFieldPairs) {
    const source = direction === "company" ? legacy : canonical;
    const target = direction === "company" ? canonical : legacy;
    if (Object.prototype.hasOwnProperty.call(record, source)) {
      record[target] = record[source];
      delete record[source];
    }
  }
  for (const [key, nested] of Object.entries(record)) {
    if (nested && typeof nested === "object")
      record[key] = convertFields(nested, direction);
  }
  return record as T;
}

function convertUnambiguousFields<T>(
  value: T,
  direction: "company" | "client",
): T {
  if (hasAmbiguousClientFields(value)) {
    throw new Error("Ambiguous client/company field values");
  }
  return convertFields(value, direction);
}

export function toCompanyFields<T>(value: T): T {
  return convertUnambiguousFields(value, "company");
}

export function toClientFields<T>(value: T): T {
  return convertUnambiguousFields(value, "client");
}
