import { randomUUID } from "node:crypto";
import type { OpportunitiesRepository, OpportunitySummary } from "../contracts";
import { getPostgresPool } from "./connection";

/**
 * Espelha o timestamp UTC gravado pelos defaults do schema
 * (database/postgresql/init.sql): "YYYY-MM-DDTHH:MM:SS.sssZ", comparável
 * lexicograficamente.
 */
const nowUtcSql = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// Lista única de campos aceitos (nunca derivada do corpo da requisição),
// espelhando src/lib/repositories/sqlite/opportunities.ts. Somente nomes desta
// lista chegam ao SQL, garantindo que dados do usuário nunca virem colunas.
const fields = [
  "name",
  "company_id",
  "contact_id",
  "technology",
  "value",
  "currency",
  "service_type",
  "recurring_revenue",
  "resources",
  "budget",
  "budget_currency",
  "notes",
  "customer_need",
  "offered_solution",
  "project_hours",
  "opened_at",
  "expected_close_at",
  "status",
  "loss_reason",
];

// Campos monetários/horas ficam em TEXT com decimal canônico para preservar a
// precisão (ex.: "1234.56").
const decimalFields = new Set(["value", "budget", "project_hours"]);

export async function listOpportunityOptions() {
  const options = { technology: [] as string[], service_type: [] as string[] };
  for (const type of ["technology", "service_type"] as const) {
    const result = await getPostgresPool().query<{ name: string }>(
      `SELECT name FROM opportunity_options WHERE type = $1
       UNION SELECT ${type} AS name FROM opportunities WHERE ${type} IS NOT NULL AND ${type} <> ''`,
      [type],
    );
    options[type] = result.rows.map((row) => row.name).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }
  return options;
}

export async function createOpportunityOption(type: "technology" | "service_type", name: string) {
  const result = await getPostgresPool().query<{ name: string }>(
    `INSERT INTO opportunity_options (id, type, name)
     SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM opportunities WHERE ${type} = $3)
     ON CONFLICT (type, name) DO NOTHING RETURNING name`,
    [randomUUID(), type, name],
  );
  return result.rows[0]?.name ?? null;
}

function normalizeField(field: string, value: unknown) {
  if (value === "" || value === undefined || value === null) return null;
  if (decimalFields.has(field)) return String(value);
  return value;
}

export async function listOpportunities(
  query: string | null,
  companyId: string | null,
  status: string | null,
): Promise<Record<string, any>[]> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `SELECT o.*, c.company_name, p.full_name AS contact_name
     FROM opportunities o
      JOIN companies c ON c.id = o.company_id
      JOIN contacts p ON p.id = o.contact_id AND p.company_id = o.company_id
     WHERE ($1::text IS NULL
       OR crm_normalize(o.name) LIKE '%' || crm_normalize($1::text) || '%'
       OR crm_normalize(c.company_name) LIKE '%' || crm_normalize($1::text) || '%'
       OR crm_normalize(p.full_name) LIKE '%' || crm_normalize($1::text) || '%')
        AND ($2::text IS NULL OR o.company_id = $2::text)
       AND ($3::text IS NULL OR o.status = $3::text)
     ORDER BY o.created_at DESC`,
    [query, companyId, status],
  );
  return result.rows;
}

export async function listOpportunitySummaries(
  query: string | null,
  companyId: string | null,
  status: string | null,
  range: { limit: number; offset: number; sort: "asc" | "desc" },
): Promise<OpportunitySummary[]> {
  const result = await getPostgresPool().query<OpportunitySummary>(
    `SELECT o.id, o.name, o.company_id, o.contact_id, o.status, o.value,
       o.currency, o.opened_at, o.expected_close_at, o.service_type,
       o.technology, c.company_name, p.full_name AS contact_name
     FROM opportunities o
     JOIN companies c ON c.id = o.company_id
     JOIN contacts p ON p.id = o.contact_id AND p.company_id = o.company_id
     WHERE ($1::text IS NULL OR crm_normalize(o.name) LIKE '%' || crm_normalize($1) || '%'
       OR crm_normalize(c.company_name) LIKE '%' || crm_normalize($1) || '%'
       OR crm_normalize(p.full_name) LIKE '%' || crm_normalize($1) || '%')
       AND ($2::text IS NULL OR o.company_id = $2::text)
       AND ($3::text IS NULL OR o.status = $3::text)
     ORDER BY (o.expected_close_at IS NULL) ASC,
       o.expected_close_at ${range.sort === "asc" ? "ASC" : "DESC"},
       o.created_at DESC, o.id DESC
     LIMIT $4 OFFSET $5`,
    [query, companyId, status, range.limit, range.offset],
  );
  return result.rows;
}

export async function createOpportunity(
  body: Record<string, unknown>,
): Promise<Record<string, any> | null> {
  // Só insere quando o cliente está ativo e o contato pertence a esse cliente;
  // sem linha produzida, retorna null (como no SQLite).
  const columns = fields.filter((field) => body[field] !== undefined);
  const values: unknown[] = [randomUUID()];
  const positions: Record<string, number> = {};
  for (const column of columns) {
    positions[column] = values.length + 1;
    values.push(normalizeField(column, body[column]));
  }

  const result = await getPostgresPool().query<Record<string, any>>(
    `INSERT INTO opportunities (id, ${columns.join(", ")})
     SELECT $1, ${columns.map((column) => `$${positions[column]}`).join(", ")}
      WHERE EXISTS (SELECT 1 FROM companies c WHERE c.id = $${positions.company_id} AND c.is_active = 1)
      AND EXISTS (SELECT 1 FROM contacts p WHERE p.id = $${positions.contact_id} AND p.company_id = $${positions.company_id})
     RETURNING *`,
    values,
  );
  return result.rows[0] ?? null;
}

export async function changeOpportunityStatus(
  id: string,
  status: string,
  reason: string | null,
): Promise<Record<string, any> | null> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `UPDATE opportunities SET status = $2, loss_reason = $3,
     updated_at = ${nowUtcSql}
     WHERE id = $1 RETURNING id`,
    [id, status, reason],
  );
  return result.rows[0] ?? null;
}

export async function updateOpportunity(
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, any> | null> {
  // Atualização dinâmica restrita à lista permitida; a associação cliente/contato
  // é revalidada com as MESMAS condições do create (cliente ativo + contato do
  // mesmo cliente), retornando null quando nada for atualizado.
  const keys = fields.filter((key) => body[key] !== undefined);
  const values: unknown[] = [id];
  const positions: Record<string, number> = {};
  for (const key of keys) {
    positions[key] = values.length + 1;
    values.push(normalizeField(key, body[key]));
  }
  const assignments = keys
    .map((key) => `${key} = $${positions[key]}`)
    .join(", ");

  const result = await getPostgresPool().query<Record<string, any>>(
    `UPDATE opportunities SET ${assignments},
     updated_at = ${nowUtcSql}
     WHERE id = $1
      AND EXISTS (SELECT 1 FROM companies c WHERE c.id = $${positions.company_id} AND c.is_active = 1)
      AND EXISTS (SELECT 1 FROM contacts p WHERE p.id = $${positions.contact_id} AND p.company_id = $${positions.company_id})
     RETURNING *`,
    values,
  );
  return result.rows[0] ?? null;
}

export async function getOpportunity(
  id: string,
): Promise<Record<string, any> | null> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `SELECT o.*, c.company_name, p.full_name AS contact_name,
       p.email AS contact_email, p.phone AS contact_phone
     FROM opportunities o
      JOIN companies c ON c.id = o.company_id
      JOIN contacts p ON p.id = o.contact_id AND p.company_id = o.company_id
     WHERE o.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export const postgresOpportunitiesRepository: OpportunitiesRepository = {
  listOpportunityOptions,
  createOpportunityOption,
  listOpportunities,
  listOpportunitySummaries,
  createOpportunity,
  changeOpportunityStatus,
  updateOpportunity,
  getOpportunity,
};
