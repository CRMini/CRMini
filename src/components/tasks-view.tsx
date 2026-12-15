"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/components/breadcrumbs";
import EmptyState from "@/components/empty-state";
import { RowActionButton, RowActionLink } from "@/components/row-action";
import { formatBrazilDateTime, toCivilDateTimeInput } from "@/lib/brazil-date";

type ContextType = "company" | "contact" | "opportunity" | "lead";
type TaskStatus = "Agendada" | "Concluída" | "Cancelada" | "Atrasada";
type Task = {
  id: string;
  contact_type: string;
  subject: string;
  description: string | null;
  scheduled_at: string;
  duration_minutes?: number | null;
  status: TaskStatus;
  display_status?: TaskStatus;
  context: { type: ContextType; id: string };
  related_contact_id?: string | null;
  context_name?: string | null;
  company_name?: string | null;
  contact_name?: string | null;
};
type ContextOption = {
  id: string;
  label: string;
  company_id?: string;
  is_active?: boolean;
};
type References = Record<ContextType, ContextOption[]>;

const taskTypes = ["Tarefa", "Ligar", "Reunião", "Almoço", "Visita", "WhatsApp"];
const statuses: TaskStatus[] = ["Agendada", "Concluída", "Cancelada", "Atrasada"];
const contextLabels: Record<ContextType, string> = {
  company: "Empresa",
  contact: "Contato",
  opportunity: "Oportunidade",
  lead: "Lead",
};
const emptyReferences: References = {
  company: [],
  contact: [],
  opportunity: [],
  lead: [],
};
const emptyForm = {
  contact_type: "Tarefa",
  subject: "",
  description: "",
  scheduled_at: toCivilDateTimeInput(),
  duration_minutes: "",
  context_type: "company" as ContextType,
  context_id: "",
  related_contact_id: "",
};

async function responseJson(response: Response) {
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      typeof data?.error === "string" ? data.error : "Não foi possível concluir a operação.",
    );
  return data;
}

function optionLabel(value: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.trim()) return candidate;
  }
  return "Registro sem nome";
}

async function loadReferences(): Promise<References> {
  const endpoints: Array<[ContextType, string]> = [
    ["company", "/api/companies?compact=1"],
    ["contact", "/api/contacts"],
    ["opportunity", "/api/opportunities"],
    ["lead", "/api/leads"],
  ];
  const rows = await Promise.all(
    endpoints.map(async ([type, endpoint]) => {
      const response = await fetch(endpoint);
      const data = await responseJson(response);
      if (!Array.isArray(data))
        throw new Error(`Não foi possível carregar ${contextLabels[type].toLowerCase()}s.`);
      const options = data.map((record: Record<string, unknown>) => ({
        id: String(record.id),
        label:
          type === "contact"
            ? optionLabel(record, "full_name")
            : type === "opportunity"
              ? optionLabel(record, "name")
              : optionLabel(record, "company_name", "name"),
        ...(typeof record.company_id === "string"
          ? { company_id: record.company_id }
          : {}),
        ...(typeof record.is_active === "boolean"
          ? { is_active: record.is_active }
          : {}),
      }));
      return [type, options] as const;
    }),
  );
  return Object.fromEntries(rows) as References;
}

export default function TasksView({
  mode = "list",
  taskId,
}: {
  mode?: "list" | "form" | "edit";
  taskId?: string;
}) {
  const router = useRouter();
  const isForm = mode !== "list";
  const isEdit = mode === "edit";
  const [filtersReady, setFiltersReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [references, setReferences] = useState<References>(emptyReferences);
  const [date, setDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ ...emptyForm });
  const [taskLoaded, setTaskLoaded] = useState(!isEdit);

  useEffect(() => {
    if (mode !== "form") return;
    const params = new URLSearchParams(window.location.search);
    const contextType = params.get("context_type");
    const contextId = params.get("context_id");
    if (
      contextId &&
      (contextType === "company" ||
        contextType === "contact" ||
        contextType === "opportunity" ||
        contextType === "lead")
    ) {
      setForm((current) => ({
        ...current,
        context_type: contextType,
        context_id: contextId,
      }));
    }
  }, [mode]);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (date) params.set("date", date);
      const path = `/api/tasks${params.size ? `?${params.toString()}` : ""}`;
      setTasks(await responseJson(await fetch(path)));
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    if (mode !== "list") return;
    try {
      setDate(sessionStorage.getItem("tasks-date-filter") ?? "");
    } catch {
      // The date filter remains available when session storage is disabled.
    } finally {
      setFiltersReady(true);
    }
  }, [mode]);

  useEffect(() => {
    if (!filtersReady || mode !== "list") return;
    try {
      if (date) sessionStorage.setItem("tasks-date-filter", date);
      else sessionStorage.removeItem("tasks-date-filter");
    } catch {
      // Persisting this convenience filter is optional.
    }
  }, [date, filtersReady, mode]);

  useEffect(() => {
    if (mode === "list" && filtersReady)
      loadTasks().catch((reason: Error) => setError(reason.message));
  }, [filtersReady, loadTasks, mode]);

  useEffect(() => {
    if (!isForm) return;
    loadReferences()
      .then(setReferences)
      .catch((reason: Error) => setError(reason.message));
  }, [isForm]);

  useEffect(() => {
    if (!isEdit || !taskId) return;
    setLoading(true);
    fetch(`/api/tasks/${taskId}`)
      .then(responseJson)
      .then((task: Task) => {
        setForm({
          contact_type: task.contact_type,
          subject: task.subject,
          description: task.description ?? "",
          scheduled_at: toCivilDateTimeInput(new Date(task.scheduled_at)),
          duration_minutes: task.duration_minutes ? String(task.duration_minutes) : "",
          context_type: task.context.type,
          context_id: task.context.id,
          related_contact_id: task.related_contact_id ?? "",
        });
        setTaskLoaded(true);
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [isEdit, taskId]);

  const contextOptions = useMemo(
    () => references[form.context_type],
    [form.context_type, references],
  );
  const relatedContacts = useMemo(
    () =>
      references.contact.filter(
        (contact) => contact.company_id === form.context_id,
      ),
    [form.context_id, references.contact],
  );

  function updateForm(field: keyof typeof emptyForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    const body = {
      contact_type: form.contact_type,
      subject: form.subject.trim(),
      description: form.description.trim() || undefined,
      scheduled_at: new Date(`${form.scheduled_at}-03:00`).toISOString(),
      ...(form.duration_minutes
        ? { duration_minutes: Number(form.duration_minutes) }
        : {}),
      ...(!isEdit
        ? {
            context: {
              type: form.context_type,
              id: form.context_id,
            },
            ...(form.context_type === "company" && form.related_contact_id
              ? { related_contact_id: form.related_contact_id }
              : {}),
          }
        : {}),
    };
    try {
      await responseJson(
        await fetch(isEdit ? `/api/tasks/${taskId}` : "/api/tasks", {
          method: isEdit ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      router.push("/tarefas");
      router.refresh();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(task: Task, nextStatus: "Concluída" | "Cancelada") {
    if (
      nextStatus === "Cancelada" &&
      !window.confirm(`Cancelar a tarefa “${task.subject}”?`)
    )
      return;
    setError("");
    try {
      await responseJson(
        await fetch(`/api/tasks/${task.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }),
      );
      await loadTasks();
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  const visibleTasks = tasks.filter((task) => {
    const displayStatus = task.display_status ?? task.status;
    return (
      (!statusFilter || displayStatus === statusFilter) &&
      (!typeFilter || task.contact_type === typeFilter)
    );
  });

  const pageTitle = isEdit ? "Editar tarefa" : "Nova tarefa";
  return (
    <main className="records-page">
      <Breadcrumbs
        items={[
          { label: "Meu espaço", href: "/" },
          { label: "Tarefas", href: isForm ? "/tarefas" : undefined },
          ...(isForm ? [{ label: pageTitle }] : []),
        ]}
      />
      <header className="records-header">
        <div>
          <p className="eyebrow">RELACIONAMENTO</p>
          <h1>{isForm ? pageTitle : "Tarefas"}</h1>
          <p className="subheading">
            Organize seus acompanhamentos com empresas, contatos e oportunidades.
          </p>
        </div>
        {isForm ? (
          <Link className="text-link" href="/tarefas">
            ← Voltar às tarefas
          </Link>
        ) : (
          <Link className="primary-button" href="/tarefas/nova">
            ＋ Nova tarefa
          </Link>
        )}
      </header>

      {isForm ? (
        <section className="form-section">
          <div className="form-section-heading">
            <div>
              <h2>Dados da tarefa</h2>
              <p>Defina o acompanhamento, quando acontecerá e a que registro se refere.</p>
            </div>
          </div>
          {isEdit && loading ? (
            <p role="status">Carregando tarefa...</p>
          ) : !taskLoaded ? null : (
            <form className="client-form" onSubmit={submit}>
              <div className="form-grid">
                <label className="form-field">
                  Tipo *
                  <select
                    name="contact_type"
                    required
                    value={form.contact_type}
                    onChange={(event) => updateForm("contact_type", event.target.value)}
                  >
                    {taskTypes.map((type) => <option key={type}>{type}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  Assunto *
                  <input
                    name="subject"
                    required
                    maxLength={200}
                    value={form.subject}
                    onChange={(event) => updateForm("subject", event.target.value)}
                  />
                </label>
                <label className="form-field">
                  Descrição
                  <textarea
                    name="description"
                    maxLength={5000}
                    value={form.description}
                    onChange={(event) => updateForm("description", event.target.value)}
                  />
                </label>
                <label className="form-field">
                  Data e hora *
                  <input
                    name="scheduled_at"
                    type="datetime-local"
                    required
                    value={form.scheduled_at}
                    onChange={(event) => updateForm("scheduled_at", event.target.value)}
                  />
                </label>
                <label className="form-field">
                  Duração (minutos)
                  <input
                    name="duration_minutes"
                    type="number"
                    min="1"
                    step="1"
                    value={form.duration_minutes}
                    onChange={(event) => updateForm("duration_minutes", event.target.value)}
                  />
                </label>
                <label className="form-field">
                  Contexto *
                  <select
                    value={form.context_type}
                    disabled={isEdit}
                    required
                    onChange={(event) => {
                      const type = event.target.value as ContextType;
                      setForm((current) => ({
                        ...current,
                        context_type: type,
                        context_id: "",
                        related_contact_id: "",
                      }));
                    }}
                  >
                    {(Object.keys(contextLabels) as ContextType[]).map((type) => (
                      <option key={type} value={type}>{contextLabels[type]}</option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  {contextLabels[form.context_type]} *
                  <select
                    value={form.context_id}
                    disabled={isEdit || references[form.context_type].length === 0}
                    required
                    onChange={(event) => {
                      setForm((current) => ({
                        ...current,
                        context_id: event.target.value,
                        related_contact_id: "",
                      }));
                    }}
                  >
                    <option value="">Selecione</option>
                    {contextOptions
                      .filter((option) => option.is_active !== false)
                      .map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                  </select>
                </label>
                {form.context_type === "company" && (
                  <label className="form-field">
                    Contato relacionado (opcional)
                    <select
                      value={form.related_contact_id}
                      disabled={isEdit || !form.context_id}
                      onChange={(event) => updateForm("related_contact_id", event.target.value)}
                    >
                      <option value="">Nenhum contato</option>
                      {relatedContacts.map((contact) => (
                        <option key={contact.id} value={contact.id}>{contact.label}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="form-actions">
                <Link className="filter-button" href="/tarefas">Cancelar</Link>
                <button className="primary-button" type="submit" disabled={saving}>
                  {saving ? "Salvando..." : isEdit ? "Salvar alterações" : "Criar tarefa"}
                </button>
              </div>
            </form>
          )}
          {error && isEdit && !taskLoaded && (
            <p className="form-error" role="alert">{error}</p>
          )}
        </section>
      ) : (
        <>
          <div className="contact-filters task-filters">
            <label>
              <span>Dia</span>
              <input
                aria-label="Filtrar tarefas por dia"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
            <label>
              <span>Status</span>
              <select
                aria-label="Filtrar por status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="">Todos</option>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <label>
              <span>Tipo</span>
              <select
                aria-label="Filtrar por tipo"
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
              >
                <option value="">Todos</option>
                {taskTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <span className="contact-count">{visibleTasks.length} tarefa(s)</span>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {loading ? (
            <p role="status">Carregando tarefas...</p>
          ) : !visibleTasks.length && !error ? (
            <EmptyState
              icon="✓"
              title="Nenhuma tarefa encontrada"
              description="Crie uma tarefa ou ajuste os filtros."
              action={
                <Link className="primary-button" href="/tarefas/nova">
                  ＋ Nova tarefa
                </Link>
              }
            />
          ) : !visibleTasks.length ? null : (
            <section className="task-list-section" aria-label="Lista de tarefas">
              <header className="task-list-header">
                <span>Tarefa</span>
                <span>Contexto</span>
                <span>Data e hora</span>
                <span>Status e ações</span>
              </header>
              <div className="contact-list">
                {visibleTasks.map((task) => {
                  const displayStatus = task.display_status ?? task.status;
                  const relatedName =
                    task.context_name ||
                    (task.context.type === "contact"
                      ? task.contact_name
                      : task.company_name) ||
                    contextLabels[task.context.type];
                  const canUpdate = task.status === "Agendada";
                  return (
                    <article className="contact-row task-row" key={task.id}>
                      <div className="contact-list-avatar" aria-hidden="true">
                        {task.contact_type.slice(0, 1).toLocaleUpperCase("pt-BR")}
                      </div>
                      <div className="contact-list-person">
                        <b>{task.subject}</b>
                        <span>{task.contact_type}{task.duration_minutes ? ` · ${task.duration_minutes} min` : ""}</span>
                        {task.description && <span>{task.description}</span>}
                      </div>
                      <div className="contact-list-company">
                        <span>
                          <b>{relatedName}</b>
                          {task.context.type === "company" && task.contact_name && (
                            <small>{task.contact_name}</small>
                          )}
                          <small>{contextLabels[task.context.type]}</small>
                        </span>
                      </div>
                      <time className="task-date" dateTime={task.scheduled_at}>
                        {formatBrazilDateTime(task.scheduled_at)}
                      </time>
                      <div className="task-row-controls">
                        <span className="task-display-status">{displayStatus}</span>
                        <div className="task-row-actions">
                          <RowActionLink
                            href={`/tarefas/${task.id}/editar`}
                            icon="✎"
                            label={`Editar tarefa ${task.subject}`}
                          />
                          {canUpdate && (
                            <>
                              <RowActionButton
                                icon="✓"
                                label={`Concluir tarefa ${task.subject}`}
                                onClick={() => void changeStatus(task, "Concluída")}
                                disabled={saving}
                              />
                              <RowActionButton
                                icon="⊘"
                                label={`Cancelar tarefa ${task.subject}`}
                                tone="danger"
                                onClick={() => void changeStatus(task, "Cancelada")}
                                disabled={saving}
                              />
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
