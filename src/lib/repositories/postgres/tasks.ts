import { randomUUID } from "node:crypto";
import { parseTaskContext } from "@/lib/task-validation";
import type {
  CreateTaskInput,
  TaskContext,
  TasksRepository,
} from "../contracts";
import { getPostgresPool } from "./connection";

/**
 * Espelha o timestamp UTC gravado pelos defaults do schema
 * (database/postgresql/init.sql): "YYYY-MM-DDTHH:MM:SS.sssZ", comparável
 * lexicograficamente.
 */
const nowUtcSql = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

type TaskRow = Record<string, any> & {
  context_type: TaskContext["type"];
  context_id: string;
};

function withTaskContext(row: TaskRow) {
  const { context_type, context_id, ...task } = row;
  return {
    ...task,
    context: { type: context_type, id: context_id } satisfies TaskContext,
  };
}

export async function listTasks(
  start: string | null,
  end: string | null,
  status: string | null,
): Promise<Record<string, any>[]> {
  const result = await getPostgresPool().query<TaskRow>(
    `SELECT t.id, t.contact_type, t.subject, t.description, t.scheduled_at, t.status,
       link.entity_type AS context_type, link.entity_id AS context_id,
       CASE
         WHEN link.entity_type = 'company' THEN link.entity_id
         WHEN link.entity_type = 'contact' THEN p.company_id
         WHEN link.entity_type = 'opportunity' THEN o.company_id
         ELSE NULL
       END AS company_id,
       CASE
         WHEN link.entity_type = 'company' THEN association.contact_id
         WHEN link.entity_type = 'contact' THEN p.id
         WHEN link.entity_type = 'opportunity' THEN o.contact_id
         ELSE NULL
       END AS contact_id,
       COALESCE(c.company_name, pc.company_name, oc.company_name, l.company_name) AS company_name,
       COALESCE(
         related_contact.full_name,
         p.full_name,
         op.full_name,
         NULLIF(trim(concat_ws(' ', l.contact_first_name, l.contact_last_name)), '')
       ) AS contact_name
     FROM tasks t
      LEFT JOIN task_entity_links link ON link.task_id = t.id
      LEFT JOIN task_contact_associations association
        ON association.task_id = t.id AND link.entity_type = 'company'
      LEFT JOIN contacts related_contact ON related_contact.id = association.contact_id
      LEFT JOIN companies c
        ON link.entity_type = 'company' AND c.id = link.entity_id
      LEFT JOIN contacts p
        ON link.entity_type = 'contact' AND p.id = link.entity_id
      LEFT JOIN companies pc ON pc.id = p.company_id
      LEFT JOIN opportunities o
        ON link.entity_type = 'opportunity' AND o.id = link.entity_id
      LEFT JOIN companies oc ON oc.id = o.company_id
      LEFT JOIN contacts op ON op.id = o.contact_id AND op.company_id = o.company_id
      LEFT JOIN leads l ON link.entity_type = 'lead' AND l.id = link.entity_id
     WHERE ($1::text IS NULL OR (t.scheduled_at >= $1::text AND t.scheduled_at < $2::text))
       AND ($3::text IS NULL OR t.status = $3::text)
     ORDER BY t.scheduled_at`,
    [start, end, status],
  );
  return result.rows.map(withTaskContext);
}

export async function createTask(
  body: CreateTaskInput,
): Promise<Record<string, any> | null> {
  const parsed = parseTaskContext(body as unknown as Record<string, unknown>);
  if (!parsed) return null;

  const { context, relatedContactId } = parsed;
  // Instantes são persistidos normalizados em UTC ISO-8601 ("...Z"), mantendo a
  // comparação lexicográfica equivalente à cronológica, como no SQLite.
  const scheduledAt = new Date(body.scheduled_at).toISOString();
  const client = await getPostgresPool().connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Os nomes de tabela/coluna são constantes por contexto; IDs continuam
    // parametrizados. Os triggers do schema são a última defesa contra corridas.
    const targetQuery = {
      company:
        "SELECT id FROM companies WHERE id = $1 AND is_active = 1",
      contact: `SELECT p.id, p.company_id
        FROM contacts p
        JOIN companies c ON c.id = p.company_id
        WHERE p.id = $1 AND p.is_active = 1 AND c.is_active = 1`,
      opportunity:
        "SELECT id, company_id, contact_id FROM opportunities WHERE id = $1",
      lead: "SELECT id FROM leads WHERE id = $1 AND is_active = 1",
    }[context.type];
    const targetResult = await client.query(targetQuery, [context.id]);
    const target = targetResult.rows[0] as
      | { id: string; company_id?: string; contact_id?: string }
      | undefined;

    if (!target) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return null;
    }

    if (relatedContactId) {
      const relatedContactResult = await client.query(
        `SELECT id FROM contacts
         WHERE id = $1 AND company_id = $2 AND is_active = 1`,
        [relatedContactId, context.id],
      );
      if (!relatedContactResult.rows[0]) {
        await client.query("ROLLBACK");
        transactionStarted = false;
        return null;
      }
    }

    const taskId = randomUUID();
    const taskResult = await client.query<Record<string, any>>(
      `INSERT INTO tasks (
         id, contact_type, subject, description, scheduled_at
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        taskId,
        body.contact_type,
        body.subject.trim(),
        body.description || null,
        scheduledAt,
      ],
    );
    const row = taskResult.rows[0];
    if (!row) throw new Error("TASK_INSERT_FAILED");

    await client.query(
      `INSERT INTO task_entity_links (task_id, entity_type, entity_id)
       VALUES ($1, $2, $3)`,
      [taskId, context.type, context.id],
    );

    if (relatedContactId) {
      await client.query(
        `INSERT INTO task_contact_associations (task_id, contact_id)
         VALUES ($1, $2)`,
        [taskId, relatedContactId],
      );
    }

    await client.query("COMMIT");
    transactionStarted = false;

    const companyId =
      context.type === "company"
        ? context.id
        : context.type === "contact" || context.type === "opportunity"
          ? target.company_id ?? null
          : null;
    const contactId =
      context.type === "company"
        ? relatedContactId
        : context.type === "contact"
          ? context.id
          : context.type === "opportunity"
            ? target.contact_id ?? null
            : null;

    return {
      ...row,
      company_id: companyId,
      contact_id: contactId,
      context,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserva o erro original da transação.
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function updateTaskStatus(
  id: string,
  status: unknown,
): Promise<Record<string, any> | null> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `UPDATE tasks SET status = $2,
     updated_at = ${nowUtcSql}
     WHERE id = $1 RETURNING id, status`,
    [id, status],
  );
  return result.rows[0] ?? null;
}

export const postgresTasksRepository: TasksRepository = {
  listTasks,
  createTask,
  updateTaskStatus,
};
