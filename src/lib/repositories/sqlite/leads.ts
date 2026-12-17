import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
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
} from "@/lib/lead-validation";
import { canTransitionLeadStatus, isLeadStatus } from "@/lib/lead-status";
import { LeadStatusTransitionConflictError } from "../errors";
import type { LeadStatusHistoryEntry, LeadsRepository } from "../contracts";
import { convertLead } from "./lead-conversion";

/**
 * Listagem de leads (somente ativos), com as referências resolvidas por LEFT
 * JOIN. A busca textual usa a função `normalize` registrada em src/lib/db.ts
 * (minúsculas e sem acentos), cobrindo razão social, nome fantasia, nome e
 * sobrenome do contato e CNPJ. O filtro de status é opcional.
 */
export async function listLeads(
  search: string | null,
  statuses: string[] | null,
  range?: { limit: number; offset: number },
): Promise<Record<string, any>[]> {
  const filters = statuses?.length ? statuses : null;
  const statusParams = Object.fromEntries(
    (filters ?? []).map((status, index) => [`status${index}`, status]),
  );
  const statusClause = filters
    ? `AND l.status IN (${filters
        .map((_, index) => `@status${index}`)
        .join(", ")})`
    : "";
  return getDb()
    .prepare(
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
           ORDER BY julianday(t.scheduled_at), t.id LIMIT 1) AS next_activity_at,
          (SELECT t.scheduled_at FROM tasks t
           JOIN task_entity_links link ON link.task_id = t.id
           WHERE link.entity_type = 'lead' AND link.entity_id = l.id
             AND t.status = 'Agendada'
             AND t.contact_type IN ('Reunião', 'compromisso')
           ORDER BY julianday(t.scheduled_at), t.id LIMIT 1) AS meeting_at`}
        FROM leads l
        LEFT JOIN lead_sources ls ON ls.id = l.lead_source_id
        ${range
          ? ""
          : `LEFT JOIN industries ind ON ind.id = l.industry_id
        LEFT JOIN segments seg ON seg.id = l.segment_id
        LEFT JOIN cities c ON c.id = l.city_id
        LEFT JOIN countries co ON co.id = l.country_id`}
       WHERE l.is_active = 1
         AND (@search IS NULL
           OR normalize(l.company_name) LIKE '%' || normalize(@search) || '%'
           OR normalize(l.trade_name) LIKE '%' || normalize(@search) || '%'
           OR normalize(l.contact_first_name) LIKE '%' || normalize(@search) || '%'
           OR normalize(l.contact_last_name) LIKE '%' || normalize(@search) || '%'
           OR normalize(l.tax_id) LIKE '%' || normalize(@search) || '%')
         ${statusClause}
        ORDER BY l.updated_at DESC, l.id DESC
        ${range ? "LIMIT @limit OFFSET @offset" : ""}`,
    )
    .all({ search, ...statusParams, ...(range ?? {}) }) as Record<string, any>[];
}

export async function listLeadReferences(): Promise<
  Record<LeadReferenceType, LeadReference[]>
> {
  const db = getDb();
  const references = {} as Record<LeadReferenceType, LeadReference[]>;
  for (const type of LEAD_REFERENCE_TYPES) {
    const rows = db
      .prepare(`SELECT id, name FROM ${LEAD_REFERENCE_TABLES[type]}`)
      .all() as LeadReference[];
    references[type] = sortLeadReferences(rows);
  }
  return references;
}

export async function createLeadReference(
  type: LeadReferenceType,
  name: string,
): Promise<LeadReference | null> {
  const reference: LeadReference = { id: randomUUID(), name: name.trim() };
  try {
    getDb()
      .prepare(
        `INSERT INTO ${LEAD_REFERENCE_TABLES[type]} (id, name) VALUES (?, ?)`,
      )
      .run(reference.id, reference.name);
    return reference;
  } catch (error) {
    if ((error as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE")
      return null;
    throw error;
  }
}

export async function createLead(
  body: Record<string, unknown>,
): Promise<{ id: string } | null> {
  const db = getDb();
  const record = toLeadRecord(randomUUID(), body);
  const columns = ["id", ...LEAD_WRITE_COLUMNS];
  return db
    .transaction(() => {
      db.prepare(
        `INSERT INTO leads (${columns.join(", ")}) VALUES (${columns
          .map((column) => `@${column}`)
          .join(", ")})`,
      ).run(record);
      const created = db
        .prepare("SELECT created_at FROM leads WHERE id = ?")
        .get(record.id) as { created_at: string };
      db.prepare(
        `INSERT INTO lead_status_history
          (id, lead_id, from_status, to_status, changed_at, event_order)
         VALUES (?, ?, NULL, 'Novo', ?, 1)`,
      ).run(randomUUID(), record.id, created.created_at);
      return { id: String(record.id) };
    })
    .immediate();
}

export async function getLead(id: string): Promise<Record<string, any> | null> {
  const row = getDb().prepare("SELECT * FROM leads WHERE id = ?").get(id);
  return (row as Record<string, any> | undefined) ?? null;
}

export async function updateLead(
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, any> | null> {
  const db = getDb();
  const record = toLeadUpdateRecord(body);
  const columns = Object.keys(record) as Array<keyof typeof record>;
  return db
    .transaction(() => {
      const current = db
        .prepare(
          "SELECT status, disqualification_reason FROM leads WHERE id = ?",
        )
        .get(id) as
        { status: string; disqualification_reason: string | null } | undefined;
      if (!current) return null;
      if (columns.length === 0) {
        return (
          (db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as
            Record<string, any> | undefined) ?? null
        );
      }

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
      db.prepare(
        `UPDATE leads
         SET ${updateColumns.map((column) => `${column} = @${column}`).join(", ")},
           updated_at = @updated_at
         WHERE id = @id`,
      ).run({ ...record, id, updated_at: changedAt });

      if (changedStatus) {
        const reasonSnapshot =
          nextStatus === "Desqualificado"
            ? ((record.disqualification_reason as string | null | undefined) ??
              null)
            : nextStatus === "Qualificado" &&
                current.status === "Desqualificado"
              ? current.disqualification_reason
              : null;
        db.prepare(
          `INSERT INTO lead_status_history
            (id, lead_id, from_status, to_status, changed_at, event_order,
             disqualification_reason_snapshot)
           VALUES (
             ?, ?, ?, ?, ?,
             (SELECT COALESCE(MAX(event_order), 0) + 1
              FROM lead_status_history WHERE lead_id = ?),
             ?
           )`,
        ).run(
          randomUUID(),
          id,
          current.status,
          nextStatus,
          changedAt,
          id,
          reasonSnapshot,
        );
      }

      return (
        (db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as
          Record<string, any> | undefined) ?? null
      );
    })
    .immediate();
}

export async function listLeadStatusHistory(
  id: string,
): Promise<LeadStatusHistoryEntry[] | null> {
  const db = getDb();
  const lead = db.prepare("SELECT 1 FROM leads WHERE id = ?").get(id);
  if (!lead) return null;

  return db
    .prepare(
      `SELECT id, lead_id, from_status, to_status, changed_at, event_order,
          disqualification_reason_snapshot
       FROM lead_status_history
       WHERE lead_id = ?
       ORDER BY event_order ASC`,
    )
    .all(id) as LeadStatusHistoryEntry[];
}

export const sqliteLeadsRepository: LeadsRepository = {
  listLeads,
  listLeadReferences,
  createLeadReference,
  createLead,
  getLead,
  updateLead,
  listLeadStatusHistory,
  convertLead,
};
