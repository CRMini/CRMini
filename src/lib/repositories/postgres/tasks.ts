import { randomUUID } from "node:crypto";
import { taskDisplayStatus } from "@/lib/task-status";
import { parseTaskContext } from "@/lib/task-validation";
import type {
  CreateTaskInput,
  TaskContext,
  TaskContextOption,
  TaskPageRange,
  TasksRepository,
  UpdateTaskInput,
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

const taskSelect = `
  SELECT t.id, t.contact_type, t.subject, t.description, t.responsible, t.scheduled_at,
     t.duration_minutes, t.status, t.status_changed_at, t.updated_at,
     link.entity_type AS context_type, link.entity_id AS context_id,
     association.contact_id AS related_contact_id,
     CASE
       WHEN link.entity_type = 'company' THEN link.entity_id
       WHEN link.entity_type = 'contact' THEN p.company_id
       WHEN link.entity_type = 'opportunity' THEN o.company_id
       WHEN link.entity_type = 'lead' THEN converted_opportunity.company_id
       ELSE NULL
     END AS company_id,
     CASE
       WHEN link.entity_type = 'company' THEN association.contact_id
       WHEN link.entity_type = 'contact' THEN p.id
       WHEN link.entity_type = 'opportunity' THEN o.contact_id
       ELSE NULL
     END AS contact_id,
     CASE link.entity_type
       WHEN 'company' THEN c.company_name
       WHEN 'contact' THEN p.full_name
       WHEN 'opportunity' THEN o.name
       ELSE l.company_name
     END AS context_name,
     COALESCE(c.company_name, pc.company_name, oc.company_name, converted_company.company_name, l.company_name) AS company_name,
     COALESCE(
       related_contact.full_name,
       p.full_name,
       op.full_name,
       NULLIF(trim(concat_ws(' ', l.contact_first_name, l.contact_last_name)), '')
     ) AS contact_name,
     COALESCE(related_contact.notes, p.notes, op.notes) AS contact_description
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
   LEFT JOIN opportunities converted_opportunity ON converted_opportunity.id = l.opportunity_id
   LEFT JOIN companies converted_company ON converted_company.id = converted_opportunity.company_id`;

function withTaskContext(row: TaskRow) {
  const { context_type, context_id, ...task } = row;
  return {
    ...task,
    context: { type: context_type, id: context_id } satisfies TaskContext,
    display_status: taskDisplayStatus({
      status: String(task.status),
      scheduled_at: String(task.scheduled_at),
    }),
  };
}

/**
 * Normaliza a duração enviada pela API. Ausência e string vazia viram `NULL`;
 * valores válidos já foram conferidos pela validação antes de chegar aqui.
 */
function normalizeDuration(value: number | string | null | undefined) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    if (value.trim() === "") return null;
    return Number(value.trim());
  }
  return value;
}

export async function listTasks(
  start: string | null,
  end: string | null,
  status: string | null,
  leadId: string | null = null,
  companyId: string | null = null,
  opportunityId: string | null = null,
  range?: TaskPageRange,
): Promise<Record<string, any>[]> {
  // `Atrasada` é o único estado derivado: corresponde a `Agendada` com
  // agendamento já vencido, e `Agendada` no filtro exclui essas tarefas. O
  // "agora" é um instante UTC, o mesmo formato persistido em `scheduled_at`,
  // então a comparação é lexicográfica.
  const now = new Date().toISOString();
  const result = await getPostgresPool().query<TaskRow>(
    `${taskSelect}
     WHERE ($1::text IS NULL OR (t.scheduled_at >= $1::text AND t.scheduled_at < $2::text))
       AND (
         $3::text IS NULL
         OR ($3::text = 'Atrasada' AND t.status = 'Agendada' AND t.scheduled_at < $4::text)
         OR ($3::text = 'Agendada' AND t.status = 'Agendada' AND t.scheduled_at >= $4::text)
         OR ($3::text NOT IN ('Atrasada', 'Agendada') AND t.status = $3::text)
       )
     AND ($5::text IS NULL OR (link.entity_type = 'lead' AND link.entity_id = $5))
     AND ($7::text IS NULL OR (link.entity_type = 'opportunity' AND link.entity_id = $7))
      AND ($6::text IS NULL OR
       (link.entity_type = 'company' AND link.entity_id = $6)
       OR (link.entity_type = 'contact' AND p.company_id = $6)
       OR (link.entity_type = 'opportunity' AND o.company_id = $6)
        OR (link.entity_type = 'lead' AND converted_opportunity.company_id = $6))
      ${range ? `AND ($10::text IS NULL OR link.entity_type = $10::text)
        AND ($11::text IS NULL OR link.entity_id = $11::text)
        AND ($12::text IS NULL OR t.contact_type = $12::text)` : ""}
      ORDER BY ${leadId !== null ? "t.created_at DESC, t.id DESC"
        : companyId !== null || opportunityId !== null ? "t.updated_at DESC, t.id DESC" : "t.scheduled_at, t.id"}
      ${range ? "LIMIT $8 OFFSET $9" : ""}`,
    range
      ? [
          start, end, status, now, leadId, companyId, opportunityId,
          range.limit, range.offset, range.contextType ?? null,
          range.contextId ?? null, range.contactType ?? null,
        ]
      : [start, end, status, now, leadId, companyId, opportunityId],
  );
  return result.rows.map(withTaskContext);
}

export async function listTaskContextOptions(start: string | null, end: string | null): Promise<TaskContextOption[]> {
  const result = await getPostgresPool().query<TaskContextOption>(
    `SELECT DISTINCT link.entity_type AS type, link.entity_id AS id,
      CASE link.entity_type
        WHEN 'company' THEN COALESCE(company.company_name, 'Empresa')
        WHEN 'contact' THEN COALESCE(contact.full_name, 'Contato')
        WHEN 'opportunity' THEN COALESCE(opportunity.name, 'Oportunidade')
        WHEN 'lead' THEN COALESCE(lead.company_name, 'Lead')
      END AS label
     FROM tasks t JOIN task_entity_links link ON link.task_id = t.id
     LEFT JOIN companies company ON link.entity_type = 'company' AND company.id = link.entity_id
     LEFT JOIN contacts contact ON link.entity_type = 'contact' AND contact.id = link.entity_id
     LEFT JOIN opportunities opportunity ON link.entity_type = 'opportunity' AND opportunity.id = link.entity_id
     LEFT JOIN leads lead ON link.entity_type = 'lead' AND lead.id = link.entity_id
     WHERE ($1::text IS NULL OR (t.scheduled_at >= $1::text AND t.scheduled_at < $2::text))
     ORDER BY type, label, id`,
    [start, end],
  );
  return result.rows;
}

export async function getTask(
  id: string,
): Promise<Record<string, any> | null> {
  const result = await getPostgresPool().query<TaskRow>(
    `${taskSelect} WHERE t.id = $1`,
    [id],
  );
  const row = result.rows[0];
  return row ? withTaskContext(row) : null;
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
         id, contact_type, subject, description, scheduled_at, duration_minutes, responsible
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        taskId,
        body.contact_type,
        body.subject.trim(),
        body.description || null,
        scheduledAt,
        normalizeDuration(body.duration_minutes),
        body.responsible?.trim() || null,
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

    // Releitura pelo mesmo SELECT das listagens: garante `context`,
    // `context_name`, `related_contact_id` e `display_status` consistentes.
    return await getTask(taskId);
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

export async function updateTask(
  id: string,
  body: UpdateTaskInput,
): Promise<Record<string, any> | null> {
  const scheduledAt = new Date(String(body.scheduled_at)).toISOString();
  const client = await getPostgresPool().connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // PUT substitui os campos editáveis: descrição e duração ausentes são
    // limpas. O contexto (task_entity_links/associação) não é alterado.
    const updated = await client.query(
      `UPDATE tasks SET
         contact_type = $2,
         subject = $3,
         description = $4,
         duration_minutes = $5,
         scheduled_at = $6,
         responsible = $7,
         updated_at = ${nowUtcSql}
       WHERE id = $1 AND status = 'Agendada'
       RETURNING id`,
      [
        id,
        body.contact_type,
        body.subject.trim(),
        body.description || null,
        normalizeDuration(body.duration_minutes),
        scheduledAt,
        body.responsible?.trim() || null,
      ],
    );
    if (!updated.rows[0]) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return null;
    }

    // Commit antes da releitura: a consulta vai para outra conexão do pool e,
    // sem o commit, não enxergaria a atualização.
    await client.query("COMMIT");
    transactionStarted = false;

    const result = await getPostgresPool().query<TaskRow>(
      `${taskSelect} WHERE t.id = $1`,
      [id],
    );

    const row = result.rows[0];
    return row ? withTaskContext(row) : null;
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
  const client = await getPostgresPool().connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const updated = await client.query(
      `UPDATE tasks SET status_changed_at = CASE
         WHEN status = $2 THEN status_changed_at
         WHEN $2 IN ('Concluída', 'Cancelada') THEN ${nowUtcSql}
         ELSE NULL END,
       status = $2,
       updated_at = CASE WHEN status = $2 THEN updated_at ELSE ${nowUtcSql} END
       WHERE id = $1 AND (status = 'Agendada' OR status = $2)
       RETURNING id`,
      [id, status],
    );
    if (!updated.rows[0]) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return null;
    }

    // Commit antes da releitura: a consulta vai para outra conexão do pool e,
    // sem o commit, não enxergaria a atualização.
    await client.query("COMMIT");
    transactionStarted = false;

    const result = await getPostgresPool().query<TaskRow>(
      `${taskSelect} WHERE t.id = $1`,
      [id],
    );

    const row = result.rows[0];
    return row ? withTaskContext(row) : null;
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

export const postgresTasksRepository: TasksRepository = {
  listTaskContextOptions,
  listTasks,
  getTask,
  createTask,
  updateTask,
  updateTaskStatus,
};
