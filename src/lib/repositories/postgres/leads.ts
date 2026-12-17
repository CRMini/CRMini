import { randomUUID } from "node:crypto";
import {
  LEAD_REFERENCE_TABLES,
  LEAD_REFERENCE_TYPES,
  sortLeadReferences,
  type LeadReference,
  type LeadReferenceType,
} from "@/lib/lead-references";
import {
  LEAD_WRITE_COLUMNS,
  toLeadRecord,
  toLeadUpdateRecord,
  type LeadWriteColumn,
} from "@/lib/lead-validation";
import { canTransitionLeadStatus, isLeadStatus } from "@/lib/lead-status";
import { LeadStatusTransitionConflictError } from "../errors";
import type { LeadStatusHistoryEntry, LeadsRepository } from "../contracts";
import { getPostgresPool, withPostgresTransaction } from "./connection";
import { convertLead } from "./lead-conversion";

/**
 * Listagem de leads (somente ativos), equivalente ao adaptador SQLite. A busca
 * usa `crm_normalize` (definida em database/postgresql/init.sql) e o filtro de
 * status é opcional.
 */
export async function listLeads(
  search: string | null,
  statuses: string[] | null,
  range?: { limit: number; offset: number },
): Promise<Record<string, any>[]> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `SELECT ${range
      ? `l.id, l.company_name, l.trade_name,
         l.contact_first_name, l.contact_last_name, l.contact_email,
         l.status, ls.name AS lead_source, l.updated_at`
      : `l.id, l.company_name, l.trade_name, l.tax_id,
       l.contact_first_name, l.contact_last_name, l.contact_phone, l.contact_email,
       l.status, ls.name AS lead_source,
       ind.name AS industry, seg.name AS segment,
       c.name AS city, co.name AS country,
        l.updated_at,
        (SELECT t.scheduled_at FROM tasks t
         JOIN task_entity_links link ON link.task_id = t.id
         WHERE link.entity_type = 'lead' AND link.entity_id = l.id
           AND t.status = 'Agendada'
         ORDER BY t.scheduled_at::timestamptz, t.id LIMIT 1) AS next_activity_at,
        (SELECT t.scheduled_at FROM tasks t
         JOIN task_entity_links link ON link.task_id = t.id
         WHERE link.entity_type = 'lead' AND link.entity_id = l.id
           AND t.status = 'Agendada'
           AND t.contact_type IN ('Reunião', 'compromisso')
          ORDER BY t.scheduled_at::timestamptz, t.id LIMIT 1) AS meeting_at`}
     FROM leads l
     LEFT JOIN lead_sources ls ON ls.id = l.lead_source_id
     ${range
       ? ""
       : `LEFT JOIN industries ind ON ind.id = l.industry_id
     LEFT JOIN segments seg ON seg.id = l.segment_id
     LEFT JOIN cities c ON c.id = l.city_id
     LEFT JOIN countries co ON co.id = l.country_id`}
     WHERE l.is_active = 1
       AND ($1::text IS NULL
         OR crm_normalize(l.company_name) LIKE '%' || crm_normalize($1::text) || '%'
         OR crm_normalize(l.trade_name) LIKE '%' || crm_normalize($1::text) || '%'
         OR crm_normalize(l.contact_first_name) LIKE '%' || crm_normalize($1::text) || '%'
         OR crm_normalize(l.contact_last_name) LIKE '%' || crm_normalize($1::text) || '%'
         OR crm_normalize(l.tax_id) LIKE '%' || crm_normalize($1::text) || '%')
       AND ($2::text[] IS NULL OR l.status = ANY($2::text[]))
      ORDER BY l.updated_at DESC, l.id DESC
      ${range ? "LIMIT $3 OFFSET $4" : ""}`,
    range
      ? [search, statuses?.length ? statuses : null, range.limit, range.offset]
      : [search, statuses?.length ? statuses : null],
  );
  return result.rows;
}

export async function listLeadReferences(): Promise<
  Record<LeadReferenceType, LeadReference[]>
> {
  const pool = getPostgresPool();
  const references = {} as Record<LeadReferenceType, LeadReference[]>;
  for (const type of LEAD_REFERENCE_TYPES) {
    const result = await pool.query<LeadReference>(
      `SELECT id, name FROM ${LEAD_REFERENCE_TABLES[type]}`,
    );
    references[type] = sortLeadReferences(result.rows);
  }
  return references;
}

export async function createLeadReference(
  type: LeadReferenceType,
  name: string,
): Promise<LeadReference | null> {
  try {
    const result = await getPostgresPool().query<LeadReference>(
      `INSERT INTO ${LEAD_REFERENCE_TABLES[type]} (id, name) VALUES ($1, $2)
       RETURNING id, name`,
      [randomUUID(), name.trim()],
    );
    return result.rows[0] ?? null;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return null;
    throw error;
  }
}

export async function createLead(
  body: Record<string, unknown>,
): Promise<{ id: string } | null> {
  const record = toLeadRecord(randomUUID(), body);
  const columns: Array<LeadWriteColumn | "id"> = ["id", ...LEAD_WRITE_COLUMNS];
  return withPostgresTransaction(async (client) => {
    const result = await client.query<{ id: string; created_at: string }>(
      `INSERT INTO leads (${columns.join(", ")}) VALUES (${columns
        .map((_, index) => `$${index + 1}`)
        .join(", ")}) RETURNING id, created_at`,
      columns.map((column) => record[column]),
    );
    const lead = result.rows[0];
    if (!lead) return null;
    await client.query(
      `INSERT INTO lead_status_history
        (id, lead_id, from_status, to_status, changed_at, event_order)
       VALUES ($1, $2, NULL, 'Novo', $3, 1)`,
      [randomUUID(), lead.id, lead.created_at],
    );
    return { id: lead.id };
  });
}

export async function getLead(id: string): Promise<Record<string, any> | null> {
  const result = await getPostgresPool().query(
    "SELECT * FROM leads WHERE id = $1",
    [id],
  );
  return result.rows[0] ?? null;
}

export async function updateLead(
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, any> | null> {
  const record = toLeadUpdateRecord(body);
  const columns = Object.keys(record) as Array<keyof typeof record>;
  return withPostgresTransaction(async (client) => {
    const currentResult = await client.query(
      "SELECT * FROM leads WHERE id = $1 FOR UPDATE",
      [id],
    );
    const current = currentResult.rows[0] as Record<string, any> | undefined;
    if (!current) return null;
    if (columns.length === 0) return current;

    const nextStatus =
      typeof record.status === "string" ? record.status : current.status;
    const changedStatus = nextStatus !== current.status;
    if (
      changedStatus &&
      (!isLeadStatus(current.status) ||
        !isLeadStatus(nextStatus) ||
        !canTransitionLeadStatus(current.status, nextStatus))
    ) {
      throw new LeadStatusTransitionConflictError();
    }

    if (changedStatus && nextStatus !== "Desqualificado") {
      record.disqualification_reason = null;
    }

    const updateColumns = Object.keys(record) as Array<keyof typeof record>;
    const changedAt = new Date().toISOString();
    const result = await client.query(
      `UPDATE leads
       SET ${updateColumns
         .map((column, index) => `${column} = $${index + 1}`)
         .join(", ")},
         updated_at = $${updateColumns.length + 1}
       WHERE id = $${updateColumns.length + 2}
       RETURNING *`,
      [...updateColumns.map((column) => record[column]), changedAt, id],
    );

    if (changedStatus) {
      const reasonSnapshot =
        nextStatus === "Desqualificado"
          ? ((record.disqualification_reason as string | null | undefined) ??
            null)
          : nextStatus === "Qualificado" && current.status === "Desqualificado"
            ? current.disqualification_reason
            : null;
      await client.query(
        `INSERT INTO lead_status_history
          (id, lead_id, from_status, to_status, changed_at, event_order,
           disqualification_reason_snapshot)
         VALUES (
           $1, $2, $3, $4, $5,
           (SELECT COALESCE(MAX(event_order), 0) + 1
            FROM lead_status_history WHERE lead_id = $2),
           $6
         )`,
        [
          randomUUID(),
          id,
          current.status,
          nextStatus,
          changedAt,
          reasonSnapshot,
        ],
      );
    }

    return result.rows[0] ?? null;
  });
}

export async function listLeadStatusHistory(
  id: string,
): Promise<LeadStatusHistoryEntry[] | null> {
  const pool = getPostgresPool();
  const lead = await pool.query("SELECT 1 FROM leads WHERE id = $1", [id]);
  if (!lead.rows[0]) return null;

  const result = await pool.query<LeadStatusHistoryEntry>(
    `SELECT id, lead_id, from_status, to_status, changed_at, event_order,
        disqualification_reason_snapshot
     FROM lead_status_history
     WHERE lead_id = $1
      ORDER BY event_order ASC`,
    [id],
  );
  return result.rows;
}

export const postgresLeadsRepository: LeadsRepository = {
  listLeads,
  listLeadReferences,
  createLeadReference,
  createLead,
  getLead,
  updateLead,
  listLeadStatusHistory,
  convertLead,
};
