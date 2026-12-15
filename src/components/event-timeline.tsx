"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/empty-state";
import Field from "@/components/form-field";
import { RowActionButton } from "@/components/row-action";
import { formatBrazilDate, formatBrazilDateTime, getBrazilDateString } from "@/lib/brazil-date";
import { eventTypes, type EventType } from "@/lib/event-validation";

type ContactOption = { id: string; full_name: string };

type OpportunityOption = { id: string; name: string };

type TimelineEvent = {
  id: string;
  company_id: string;
  opportunity_id: string | null;
  contact_id: string | null;
  event_type: string;
  title: string;
  details: string | null;
  occurred_at: string;
  is_origin: boolean;
  company_name: string;
  opportunity_name: string | null;
  contact_name: string | null;
};
type TimelineTask = {
  id: string;
  subject: string;
  description: string | null;
  status: string;
  display_status: string;
  scheduled_at: string;
  updated_at: string;
  status_changed_at: string | null;
  context: { type: string; id: string };
};

const typeLabels: Record<EventType, string> = {
  reuniao: "Reunião",
  ligacao: "Ligação",
  email: "E-mail",
  mensagem: "Mensagem",
  nota: "Nota",
};

const emptyForm = () => ({
  event_type: "reuniao",
  title: "",
  details: "",
  occurred_at: getBrazilDateString(),
  opportunity_id: "",
  contact_id: "",
});

export default function EventTimeline({
  clientId,
  contacts = [],
  opportunityId,
  lockOpportunity = false,
  title = "Histórico",
  taskRevision = 0,
  hidePendingTasks = false,
}: {
  clientId: string;
  contacts?: ContactOption[];
  opportunityId?: string;
  lockOpportunity?: boolean;
  title?: string;
  taskRevision?: number;
  hidePendingTasks?: boolean;
}) {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [tasks, setTasks] = useState<TimelineTask[]>([]);
  const [tasksError, setTasksError] = useState("");
  const [opportunities, setOpportunities] = useState<OpportunityOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContactName, setEditingContactName] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string;
    occurred_at?: string;
  }>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const formId = useId();

  async function load(filter = typeFilter) {
    setLoading(true);
    setError("");

    try {
      const params = opportunityId
        ? new URLSearchParams({ opportunity_id: opportunityId })
        : new URLSearchParams({ company_id: clientId });
      if (filter) params.set("type", filter);
      const response = await fetch(`/api/events?${params.toString()}`);
      const result = await response.json();
      if (!response.ok) {
        throw new Error(
          result.error || "Não foi possível carregar o histórico.",
        );
      }
      setEvents(result);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Não foi possível carregar o histórico.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(typeFilter);
    // A lista é refeita quando a empresa, a oportunidade ou o filtro muda.
  }, [clientId, opportunityId, typeFilter]);
  async function loadTasks() {
    setTasksError("");
    try {
      const response = await fetch(`/api/tasks?company_id=${encodeURIComponent(clientId)}`);
      if (!response.ok) throw new Error("Não foi possível carregar as tarefas.");
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error("Não foi possível carregar as tarefas.");
      setTasks(rows.filter((task: TimelineTask) =>
        typeof task.subject === "string" && typeof task.updated_at === "string" &&
        (!opportunityId || (task.context?.type === "opportunity" && task.context.id === opportunityId)),
      ));
    } catch {
      setTasks([]);
      setTasksError("Não foi possível carregar as tarefas.");
    }
  }
  async function updateTaskStatus(task: TimelineTask, status: "Concluída" | "Cancelada") {
    if (status === "Cancelada" && !window.confirm(`Cancelar a tarefa “${task.subject}”?`)) return;
    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error("Não foi possível atualizar a tarefa.");
      await loadTasks();
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  useEffect(() => {
    void loadTasks();
  }, [clientId, opportunityId, taskRevision]);

  useEffect(() => {
    if (lockOpportunity) return;

    let cancelled = false;

    fetch(`/api/opportunities?company_id=${encodeURIComponent(clientId)}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!cancelled) setOpportunities(result);
      })
      .catch(() => {
        // Sem oportunidades o formulário continua útil com "sem oportunidade".
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, lockOpportunity]);

  function updateForm(key: keyof ReturnType<typeof emptyForm>, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleForm() {
    if (showForm) {
      setEditingId(null);
      setForm(emptyForm());
      setFieldErrors({});
      setFormError("");
    }
    setShowForm((current) => !current);
  }

  function startEdit(event: TimelineEvent) {
    setEditingId(event.id);
    setEditingContactName(event.contact_name ?? "");
    setForm({
      event_type: event.event_type,
      title: event.title,
      details: event.details ?? "",
      occurred_at: event.occurred_at,
      opportunity_id: event.opportunity_id ?? "",
      contact_id: event.contact_id ?? "",
    });
    setFieldErrors({});
    setFormError("");
    setShowForm(true);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditingContactName("");
    setForm(emptyForm());
    setFieldErrors({});
    setFormError("");
    setShowForm(false);
  }

  async function remove(event: TimelineEvent) {
    if (
      !window.confirm("Excluir este evento? O histórico será preservado.")
    ) {
      return;
    }
    setError("");
    try {
      const response = await fetch(`/api/events/${event.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error || "Não foi possível excluir o evento.",
        );
      }
      if (editingId === event.id) cancelEdit();
      await load();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Não foi possível excluir o evento.",
      );
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: { title?: string; occurred_at?: string } = {};
    if (!form.title.trim() || form.title.trim().length > 200) {
      nextErrors.title = "Informe um título (até 200 caracteres).";
    }
    if (!form.occurred_at) {
      nextErrors.occurred_at = "Informe uma data válida.";
    } else if (form.occurred_at > getBrazilDateString()) {
      nextErrors.occurred_at = "A data do evento não pode ser futura.";
    }

    setFieldErrors(nextErrors);
    setFormError("");
    if (Object.keys(nextErrors).length) return;

    setSaving(true);

    const editing = Boolean(editingId);

    try {
      const response = await fetch(
        editing ? `/api/events/${editingId}` : "/api/events",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            company_id: clientId,
            event_type: form.event_type,
            title: form.title,
            details: form.details,
            occurred_at: form.occurred_at,
            opportunity_id: lockOpportunity
              ? opportunityId ?? null
              : form.opportunity_id || null,
            contact_id: form.contact_id || null,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(
          result.error ||
            (editing
              ? "Não foi possível salvar o evento."
              : "Não foi possível registrar o evento."),
        );
      }

      setForm(emptyForm());
      setFieldErrors({});
      setEditingId(null);
      setEditingContactName("");
      if (editing) setShowForm(false);
      await load();
    } catch (reason) {
      setFormError(
        reason instanceof Error
          ? reason.message
          : editing
            ? "Não foi possível salvar o evento."
            : "Não foi possível registrar o evento.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="form-section event-timeline-section">
      <div className="form-section-heading">
        <div>
          <h2>{title}</h2>
          <p>
            Registre conversas e acontecimentos do relacionamento. Evento é
            passado; tarefa é futuro.
          </p>
        </div>
        <button
          type="button"
          className="filter-button"
          aria-expanded={showForm}
          aria-controls={formId}
          onClick={() => setShowForm((current) => !current)}
        >
          {showForm ? "Fechar formulário" : "＋ Registrar evento"}
        </button>
      </div>

      <div className="contact-filters">
        <label>
          <span>Filtrar por tipo</span>
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
          >
            <option value="">Todos os tipos</option>
            {eventTypes.map((type) => (
              <option key={type} value={type}>
                {typeLabels[type]}
              </option>
            ))}
          </select>
        </label>
        <span className="contact-count">
          {events.length} evento{events.length === 1 ? "" : "s"}
        </span>
      </div>

      {showForm && (
        <form id={formId} className="event-form" onSubmit={submit} noValidate>
          <h3 className="event-form-title">
            {editingId ? "Editar evento" : "Novo evento"}
          </h3>
          <div className="form-grid">
            <Field
              label="Título *"
              value={form.title}
              required
              error={fieldErrors.title}
              onChange={(value) => updateForm("title", value)}
            />
            <label className="form-field">
              <span>Tipo *</span>
              <select
                value={form.event_type}
                required
                onChange={(event) =>
                  updateForm("event_type", event.target.value)
                }
              >
                {eventTypes.map((type) => (
                  <option key={type} value={type}>
                    {typeLabels[type]}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Detalhes</span>
              <textarea
                value={form.details}
                maxLength={5000}
                onChange={(event) =>
                  updateForm("details", event.target.value)
                }
              />
            </label>
            <Field
              label="Data *"
              type="date"
              value={form.occurred_at}
              required
              error={fieldErrors.occurred_at}
              onChange={(value) => updateForm("occurred_at", value)}
            />
            {!lockOpportunity && (
              <label className="form-field">
                <span>Oportunidade</span>
                <select
                  value={form.opportunity_id}
                  onChange={(event) =>
                    updateForm("opportunity_id", event.target.value)
                  }
                >
                  <option value="">— sem oportunidade —</option>
                  {opportunities.map((opportunity) => (
                    <option key={opportunity.id} value={opportunity.id}>
                      {opportunity.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="form-field">
              <span>Contato</span>
              <select
                value={form.contact_id}
                onChange={(event) =>
                  updateForm("contact_id", event.target.value)
                }
              >
                <option value="">— sem contato —</option>
                {editingId &&
                  form.contact_id &&
                  !contacts.some(
                    (contact) => contact.id === form.contact_id,
                  ) && (
                    <option value={form.contact_id}>
                      {editingContactName || "Contato atual"} (inativo)
                    </option>
                  )}
                {contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.full_name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="form-field-hint">
            Evento = passado; tarefa = futuro.
          </p>
          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}
          <div className="event-form-actions">
            {editingId && (
              <button
                type="button"
                className="subtle-button"
                onClick={cancelEdit}
              >
                Cancelar
              </button>
            )}
            <button className="primary-button" disabled={saving}>
              {saving
                ? editingId
                  ? "Salvando..."
                  : "Registrando..."
                : editingId
                  ? "Salvar evento"
                  : "Registrar evento"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p role="status">Carregando histórico...</p>
      ) : error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : events.length === 0 && !tasks.some((task) => task.status === "Concluída" || task.status === "Cancelada") ? (
        <EmptyState
          icon="🗓"
          title="Nenhum evento registrado"
          description="Quando houver uma conversa ou um fato relevante, registre aqui para manter o histórico do relacionamento."
        />
      ) : (
        <ol className="event-timeline">
          {[...events.map((event) => ({ kind: "event" as const, date: event.occurred_at, event })),
            ...tasks.filter((task) => task.status === "Concluída" || task.status === "Cancelada").map((task) => ({
              kind: "task" as const, date: task.status_changed_at, task,
            }))].sort((a, b) => {
              // Eventos têm apenas dia civil: agrupá-los no dia local da tarefa,
              // sem interpretar YYYY-MM-DD como um instante UTC.
              const dayA = a.kind === "event" ? a.date : a.date ? getBrazilDateString(new Date(a.date)) : "";
              const dayB = b.kind === "event" ? b.date : b.date ? getBrazilDateString(new Date(b.date)) : "";
              return dayB.localeCompare(dayA) ||
                (a.kind === "event" ? 0 : 1) - (b.kind === "event" ? 0 : 1) ||
                (b.date ?? "").localeCompare(a.date ?? "");
            }).map((entry) => entry.kind === "task" ? (
            <li className="event-item" key={`task-${entry.task.id}`}>
              <div className="event-item-header">
                {entry.date
                  ? <time dateTime={entry.date}>{formatBrazilDateTime(entry.date)}</time>
                  : <span>Data da transição desconhecida</span>}
                <span className="event-type">Tarefa {entry.task.status === "Concluída" ? "concluída" : "cancelada"}</span>
              </div>
              <b className="event-item-title">{entry.task.subject}</b>
              {entry.task.description && <p className="event-item-details">{entry.task.description}</p>}
            </li>
          ) : (
            (() => { const event = entry.event; return (
            <li className="event-item" key={event.id}>
              <div className="event-item-header">
                <time dateTime={event.occurred_at}>
                  {formatBrazilDate(event.occurred_at)}
                </time>
                <span className="event-type">
                  {typeLabels[event.event_type as EventType] ||
                    event.event_type}
                </span>
                {event.is_origin && (
                  <span className="event-origin">
                    Origem da oportunidade
                  </span>
                )}
              </div>
              <b className="event-item-title">{event.title}</b>
              {event.details && (
                <p className="event-item-details">{event.details}</p>
              )}
              {(event.contact_name || event.opportunity_name) && (
                <div className="event-meta">
                  {event.contact_name && (
                    <span>Contato: {event.contact_name}</span>
                  )}
                  {event.opportunity_name && (
                    <span>Oportunidade: {event.opportunity_name}</span>
                  )}
                </div>
              )}
              <div className="event-item-actions">
                <RowActionButton
                  icon="✎"
                  label="Editar evento"
                  onClick={() => startEdit(event)}
                />
                {!event.is_origin && (
                  <RowActionButton
                    icon="✕"
                    tone="danger"
                    label="Excluir evento"
                    onClick={() => void remove(event)}
                  />
                )}
              </div>
            </li>
            ); })()
          ))}
        </ol>
      )}
      {!hidePendingTasks && !opportunityId && (<div className="form-section-heading">
        <div><h2>Tarefas</h2><p>Acompanhamentos pendentes vinculados a este registro.</p></div>
        <Link className="filter-button" href={`/tarefas/nova?context_type=${opportunityId ? "opportunity" : "company"}&context_id=${encodeURIComponent(opportunityId ?? clientId)}`}>＋ Nova tarefa</Link>
      </div>)}
      {!opportunityId && tasksError && <p className="form-error" role="alert">{tasksError}</p>}
      {!hidePendingTasks && !opportunityId && (<ol className="event-timeline opportunity-related-tasks" tabIndex={0} aria-label="Tarefas por atualização mais recente">
        {tasks.filter((task) => task.status === "Agendada").sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((task) => (
          <li className="event-item" key={task.id}>
            <div className="event-item-header">
              <time dateTime={task.scheduled_at}>{formatBrazilDateTime(task.scheduled_at)}</time>
              <span className="event-type">{task.display_status}</span>
            </div>
            <b className="event-item-title">{task.subject}</b>
            {task.description && <p className="event-item-details">{task.description}</p>}
            <div className="event-item-actions">
              <Link className="text-link" href={`/tarefas/${task.id}/editar`}>Editar tarefa {task.subject}</Link>
              {task.status === "Agendada" && <>
                <RowActionButton icon="✓" label={`Concluir tarefa ${task.subject}`} onClick={() => void updateTaskStatus(task, "Concluída")} />
                <RowActionButton icon="⊘" tone="danger" label={`Cancelar tarefa ${task.subject}`} onClick={() => void updateTaskStatus(task, "Cancelada")} />
              </>}
            </div>
          </li>
        ))}
      </ol>)}
    </section>
  );
}
