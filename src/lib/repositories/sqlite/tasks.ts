import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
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

type TaskRow = Record<string, any> & {
  context_type: TaskContext["type"];
  entity_id: string;
  company_id: string | null;
  contact_id: string | null;
};

const taskSelect = `
  SELECT t.id, t.contact_type, t.subject, t.description, t.responsible, t.scheduled_at,
    t.duration_minutes, t.status, t.status_changed_at, t.updated_at,
    link.entity_type AS context_type, link.entity_id,
    association.contact_id AS related_contact_id,
    CASE
      WHEN link.entity_type = 'company' THEN link.entity_id
      WHEN link.entity_type = 'contact' THEN context_contact.company_id
      WHEN link.entity_type = 'opportunity' THEN opportunity.company_id
      WHEN link.entity_type = 'lead' THEN converted_opportunity.company_id
      ELSE NULL
    END AS company_id,
    CASE
      WHEN link.entity_type = 'company' THEN association.contact_id
      WHEN link.entity_type = 'contact' THEN link.entity_id
      WHEN link.entity_type = 'opportunity' THEN opportunity.contact_id
      ELSE association.contact_id
    END AS contact_id,
    CASE link.entity_type
      WHEN 'company' THEN company.company_name
      WHEN 'contact' THEN context_contact.full_name
      WHEN 'opportunity' THEN opportunity.name
      ELSE lead.company_name
    END AS context_name,
    COALESCE(
      company.company_name,
      contact_company.company_name,
      opportunity_company.company_name,
      converted_company.company_name,
      lead.company_name
    ) AS company_name,
    COALESCE(
      context_contact.full_name,
      opportunity_contact.full_name,
      NULLIF(trim(COALESCE(lead.contact_first_name, '') || ' ' || COALESCE(lead.contact_last_name, '')), ''),
      associated_contact.full_name
    ) AS contact_name,
    COALESCE(context_contact.notes, opportunity_contact.notes, associated_contact.notes) AS contact_description
  FROM tasks t
  JOIN task_entity_links link ON link.task_id = t.id
  LEFT JOIN task_contact_associations association ON association.task_id = t.id
  LEFT JOIN companies company
    ON link.entity_type = 'company' AND company.id = link.entity_id
  LEFT JOIN contacts context_contact
    ON link.entity_type = 'contact' AND context_contact.id = link.entity_id
  LEFT JOIN companies contact_company ON contact_company.id = context_contact.company_id
  LEFT JOIN opportunities opportunity
    ON link.entity_type = 'opportunity' AND opportunity.id = link.entity_id
  LEFT JOIN companies opportunity_company ON opportunity_company.id = opportunity.company_id
  LEFT JOIN contacts opportunity_contact ON opportunity_contact.id = opportunity.contact_id
  LEFT JOIN leads lead ON link.entity_type = 'lead' AND lead.id = link.entity_id
  LEFT JOIN opportunities converted_opportunity ON converted_opportunity.id = lead.opportunity_id
  LEFT JOIN companies converted_company ON converted_company.id = converted_opportunity.company_id
  LEFT JOIN contacts associated_contact ON associated_contact.id = association.contact_id
`;

function withTaskContext(row: TaskRow) {
  const { context_type, entity_id, ...task } = row;
  const context: TaskContext = { type: context_type, id: entity_id };
  return {
    ...task,
    context,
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

function isValidTarget(
  context: TaskContext,
  relatedContactId: string | null,
): boolean {
  const db = getDb();

  switch (context.type) {
    case "company": {
      const company = db
        .prepare("SELECT id FROM companies WHERE id = ? AND is_active = 1")
        .get(context.id);
      if (!company) return false;
      if (relatedContactId === null) return true;
      return Boolean(
        db
          .prepare(
            `SELECT p.id FROM contacts p
             JOIN companies c ON c.id = p.company_id
             WHERE p.id = ? AND p.company_id = ? AND p.is_active = 1 AND c.is_active = 1`,
          )
          .get(relatedContactId, context.id),
      );
    }
    case "contact":
      return Boolean(
        db
          .prepare(
            `SELECT p.id FROM contacts p
             JOIN companies c ON c.id = p.company_id
             WHERE p.id = ? AND p.is_active = 1 AND c.is_active = 1`,
          )
          .get(context.id),
      );
    case "opportunity":
      return Boolean(
        db.prepare("SELECT id FROM opportunities WHERE id = ?").get(context.id),
      );
    case "lead":
      return Boolean(
        db
          .prepare("SELECT id FROM leads WHERE id = ? AND is_active = 1")
          .get(context.id),
      );
  }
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
  const rows = getDb()
    .prepare(
      `${taskSelect}
       WHERE (@start IS NULL OR (t.scheduled_at >= @start AND t.scheduled_at < @end))
         AND (
           @status IS NULL
           OR (@status = 'Atrasada' AND t.status = 'Agendada' AND t.scheduled_at < @now)
           OR (@status = 'Agendada' AND t.status = 'Agendada' AND t.scheduled_at >= @now)
           OR (@status NOT IN ('Atrasada', 'Agendada') AND t.status = @status)
         )
       AND (@leadId IS NULL OR (link.entity_type = 'lead' AND link.entity_id = @leadId))
       AND (@opportunityId IS NULL OR (link.entity_type = 'opportunity' AND link.entity_id = @opportunityId))
        AND (@companyId IS NULL OR
         (link.entity_type = 'company' AND link.entity_id = @companyId)
         OR (link.entity_type = 'contact' AND context_contact.company_id = @companyId)
         OR (link.entity_type = 'opportunity' AND opportunity.company_id = @companyId)
          OR (link.entity_type = 'lead' AND converted_opportunity.company_id = @companyId))
        ${range ? `AND (@contextType IS NULL OR link.entity_type = @contextType)
          AND (@contextId IS NULL OR link.entity_id = @contextId)
          AND (@contactType IS NULL OR t.contact_type = @contactType)` : ""}
        ORDER BY ${leadId !== null ? "t.created_at DESC, t.id DESC"
          : companyId !== null || opportunityId !== null ? "t.updated_at DESC, t.id DESC" : "t.scheduled_at, t.id"}
        ${range ? "LIMIT @limit OFFSET @offset" : ""}`,
    )
    .all({
      start, end, status, now, leadId, companyId, opportunityId,
      ...(range ? {
        limit: range.limit, offset: range.offset,
        contextType: range.contextType ?? null,
        contextId: range.contextId ?? null,
        contactType: range.contactType ?? null,
      } : {}),
    }) as TaskRow[];
  return rows.map(withTaskContext);
}

export async function listTaskContextOptions(start: string | null, end: string | null): Promise<TaskContextOption[]> {
  return getDb().prepare(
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
     WHERE (@start IS NULL OR (t.scheduled_at >= @start AND t.scheduled_at < @end))
     ORDER BY type, label, id`,
  ).all({ start, end }) as TaskContextOption[];
}

export async function getTask(
  id: string,
): Promise<Record<string, any> | null> {
  const row = getDb().prepare(`${taskSelect} WHERE t.id = ?`).get(id) as
    | TaskRow
    | undefined;
  return row ? withTaskContext(row) : null;
}

export async function createTask(
  body: CreateTaskInput,
): Promise<Record<string, any> | null> {
  const parsed = parseTaskContext(body as unknown as Record<string, unknown>);
  if (!parsed) return null;

  // Instantes são persistidos normalizados em UTC ISO-8601 ("...Z"), mantendo a
  // comparação lexicográfica equivalente à cronológica, como era com TIMESTAMPTZ.
  const scheduledAt = new Date(String(body.scheduled_at)).toISOString();
  const db = getDb();

  const create = db.transaction(() => {
    if (!isValidTarget(parsed.context, parsed.relatedContactId)) return null;

    const taskId = randomUUID();
    db.prepare(
      `INSERT INTO tasks (
        id, contact_type, subject, description, scheduled_at, duration_minutes, responsible
      ) VALUES (
        @id, @contact_type, @subject, @description, @scheduled_at, @duration_minutes, @responsible
      )`,
    ).run({
      id: taskId,
      contact_type: body.contact_type,
      subject: body.subject.trim(),
      description: body.description || null,
      responsible: body.responsible?.trim() || null,
      scheduled_at: scheduledAt,
      duration_minutes: normalizeDuration(body.duration_minutes),
    });

    db.prepare(
      `INSERT INTO task_entity_links (task_id, entity_type, entity_id)
       VALUES (@task_id, @entity_type, @entity_id)`,
    ).run({
      task_id: taskId,
      entity_type: parsed.context.type,
      entity_id: parsed.context.id,
    });

    if (parsed.relatedContactId !== null) {
      db.prepare(
        `INSERT INTO task_contact_associations (task_id, contact_id)
         VALUES (@task_id, @contact_id)`,
      ).run({ task_id: taskId, contact_id: parsed.relatedContactId });
    }

    const row = db
      .prepare(`${taskSelect} WHERE t.id = ?`)
      .get(taskId) as TaskRow | undefined;
    return row ? withTaskContext(row) : null;
  });

  return create();
}

export async function updateTask(
  id: string,
  body: UpdateTaskInput,
): Promise<Record<string, any> | null> {
  const scheduledAt = new Date(String(body.scheduled_at)).toISOString();
  const db = getDb();

  // PUT substitui os campos editáveis: descrição e duração ausentes são
  // limpas. O contexto (task_entity_links/associação) não é alterado.
  const update = db.transaction(() => {
    const result = db
      .prepare(
        `UPDATE tasks SET
           contact_type = @contact_type,
           subject = @subject,
           description = @description,
           responsible = @responsible,
           duration_minutes = @duration_minutes,
           scheduled_at = @scheduled_at,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = @id AND status = 'Agendada'`,
      )
      .run({
        id,
        contact_type: body.contact_type,
        subject: body.subject.trim(),
        description: body.description || null,
        responsible: body.responsible?.trim() || null,
        duration_minutes: normalizeDuration(body.duration_minutes),
        scheduled_at: scheduledAt,
      });

    if (result.changes === 0) return null;

    const row = db.prepare(`${taskSelect} WHERE t.id = ?`).get(id) as
      | TaskRow
      | undefined;
    return row ? withTaskContext(row) : null;
  });

  return update();
}

export async function updateTaskStatus(
  id: string,
  status: unknown,
): Promise<Record<string, any> | null> {
  const db = getDb();
  const update = db.transaction(() => {
    const result = db
      .prepare(
        `UPDATE tasks SET status_changed_at = CASE
           WHEN status = @status THEN status_changed_at
           WHEN @status IN ('Concluída', 'Cancelada') THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           ELSE NULL END,
         status = @status,
         updated_at = CASE WHEN status = @status THEN updated_at ELSE strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END
         WHERE id = @id AND (status = 'Agendada' OR status = @status)`,
      )
      .run({ id, status });
    if (result.changes === 0) return null;
    const row = db.prepare(`${taskSelect} WHERE t.id = ?`).get(id) as
      | TaskRow
      | undefined;
    return row ? withTaskContext(row) : null;
  });
  return update();
}

export const sqliteTasksRepository: TasksRepository = {
  listTaskContextOptions,
  listTasks,
  getTask,
  createTask,
  updateTask,
  updateTaskStatus,
};
