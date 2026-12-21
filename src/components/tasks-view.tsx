"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Breadcrumbs from "@/components/breadcrumbs";
import EmptyState from "@/components/empty-state";
import { taskContextLabels as contextLabels, useTaskContextFilters } from "@/components/task-context-filters";
import { TaskGrid, type TaskGridRow } from "@/components/task-grid";
import { taskTypeIcons } from "@/components/task-types";
import { toCivilDateTimeInput } from "@/lib/brazil-date";
import { TASK_CONTACT_TYPES, TASK_DISPLAY_STATUSES } from "@/lib/task-validation";
import type { TaskContextOption } from "@/lib/repositories/contracts";

type ContextType = TaskGridRow["context"]["type"];
type Task = TaskGridRow & {
  related_contact_id?: string | null;
};
type ContextOption = {
  id: string;
  label: string;
  company_id?: string;
  company_name?: string;
  is_active?: boolean;
};
type References = Record<ContextType, ContextOption[]>;
type FieldName = "subject" | "description" | "responsible" | "scheduled_at" | "duration_minutes" | "context_id";

const taskTypes = TASK_CONTACT_TYPES;
const statuses = TASK_DISPLAY_STATUSES;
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
  responsible: "",
  scheduled_at: "",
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
        ...(typeof record.company_name === "string"
          ? { company_name: record.company_name }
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
  const [listOptions, setListOptions] = useState<TaskContextOption[]>([]);
  const [referencesPending, setReferencesPending] = useState(false);
  const [referencesError, setReferencesError] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [hasMore, setHasMore] = useState(false);
  const requestId = useRef(0);
  const listController = useRef<AbortController | null>(null);
  const [references, setReferences] = useState<References>(emptyReferences);
  const [date, setDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [form, setForm] = useState(() => ({ ...emptyForm, scheduled_at: toCivilDateTimeInput() }));
  const [taskLoaded, setTaskLoaded] = useState(!isEdit);
  const [lockedContext, setLockedContext] = useState(false);
  const [savedTask, setSavedTask] = useState<Task | null>(null);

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
      setLockedContext(true);
      setForm((current) => ({
        ...current,
        context_type: contextType,
        context_id: contextId,
      }));
    }
  }, [mode]);

  const contextFilter = useTaskContextFilters(tasks, listOptions, () => setPage(1), referencesPending);
  const loadTasks = useCallback(async () => {
    listController.current?.abort();
    const controller = new AbortController();
    listController.current = controller;
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        paginated: "1", page: String(page), pageSize: String(pageSize),
      });
      if (date) params.set("date", date);
      if (statusFilter) params.set("status", statusFilter);
      if (typeFilter) params.set("contact_type", typeFilter);
      if (contextFilter.type) params.set("context_type", contextFilter.type);
      if (contextFilter.id) params.set("context_id", contextFilter.id);
      const data = await responseJson(await fetch(`/api/tasks?${params}`, { signal: controller.signal }));
      if (requestId.current !== currentRequest) return;
      if (data.items.length === 0 && page > 1) setPage(page - 1);
      else {
        setTasks(data.items);
        setHasMore(data.hasMore);
      }
    } catch (reason) {
      if (requestId.current === currentRequest && !controller.signal.aborted)
        setError((reason as Error).message);
    } finally {
      if (requestId.current === currentRequest) setLoading(false);
    }
  }, [date, statusFilter, typeFilter, contextFilter.type, contextFilter.id, page, pageSize]);

  useEffect(() => {
    if (!filtersReady || mode !== "list") return;
    let active = true;
    setReferencesPending(true);
    setReferencesError("");
    setListOptions([]);
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    const controller = new AbortController();
    fetch(`/api/tasks/references${params.size ? `?${params}` : ""}`, { signal: controller.signal })
      .then(responseJson)
      .then((options: TaskContextOption[]) => {
        if (active) setListOptions(options);
      })
      .catch((reason: Error) => {
        if (active) setReferencesError(reason.message);
      })
      .finally(() => {
        if (active) setReferencesPending(false);
      });
    return () => { active = false; controller.abort(); };
  }, [date, filtersReady, mode]);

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
    if (mode === "list" && filtersReady) void loadTasks();
    return () => { requestId.current += 1; listController.current?.abort(); };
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
        setSavedTask(task);
        setForm({
          contact_type: task.contact_type,
          subject: task.subject,
          description: task.description ?? "",
          responsible: task.responsible ?? "",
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
  const contextual = isEdit || lockedContext;
  const currentOption = contextOptions.find((option) => option.id === form.context_id);
  const companyName = savedTask?.company_name || currentOption?.company_name
    || (form.context_type === "company" || form.context_type === "lead" ? currentOption?.label : "")
    || references.company.find((option) => option.id === currentOption?.company_id)?.label
    || "";
  const terminal = Boolean(savedTask && savedTask.status !== "Agendada");

  function updateForm(field: keyof typeof emptyForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  function fieldClass(field: FieldName) {
    return `form-field${fieldErrors[field] ? " has-error" : ""}`;
  }

  function fieldProps(field: FieldName) {
    return {
      "aria-labelledby": `task-${field}-label`,
      "aria-invalid": fieldErrors[field] ? true : undefined,
      "aria-describedby": fieldErrors[field] ? `task-${field}-error` : undefined,
      onInvalid: (event: FormEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const message = event.currentTarget.validationMessage;
        setFieldErrors((current) => ({ ...current, [field]: message }));
      },
    };
  }

  function fieldError(field: FieldName) {
    return fieldErrors[field] && (
      <span id={`task-${field}-error`} className="form-field-error" role="alert">{fieldErrors[field]}</span>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (terminal || saving) return;
    setError("");
    const invalid: typeof fieldErrors = {};
    if (!form.subject.trim()) invalid.subject = "Informe um assunto.";
    if (!isEdit && (!currentOption || currentOption.is_active === false))
      invalid.context_id = "Selecione um vínculo ativo.";
    setFieldErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    try {
      setSaving(true);
      const body = {
        contact_type: form.contact_type,
        subject: form.subject.trim(),
        description: form.description.trim() || undefined,
        responsible: form.responsible.trim() || undefined,
        scheduled_at: new Date(`${form.scheduled_at}-03:00`).toISOString(),
        ...(form.duration_minutes
          ? { duration_minutes: Number(form.duration_minutes) }
          : {}),
        ...(!isEdit
          ? {
              context: { type: form.context_type, id: form.context_id },
              ...(form.context_type === "company" && form.related_contact_id
                ? { related_contact_id: form.related_contact_id }
                : {}),
            }
          : {}),
      };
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

  const visibleTasks = tasks;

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
          ) : terminal ? (
            <p className="form-error" role="alert">Tarefa encerrada ou cancelada não pode ser alterada.</p>
          ) : !taskLoaded ? null : (
            <form className="client-form" onSubmit={submit}>
              <div className="form-grid">
                {contextual && (
                  <label className="form-field">
                    Empresa vinculada
                    <input readOnly value={companyName} />
                  </label>
                )}
                <label className="form-field">
                  Tipo *
                  <select
                    name="contact_type"
                    required
                    value={form.contact_type}
                    onChange={(event) => updateForm("contact_type", event.target.value)}
                  >
                    {taskTypes.map((type) => <option key={type} value={type}>{taskTypeIcons[type]} {type}</option>)}
                  </select>
                </label>
                <label className={fieldClass("subject")}>
                  <span id="task-subject-label">Assunto *</span>
                  <input
                    {...fieldProps("subject")}
                    name="subject"
                    required
                    maxLength={200}
                    value={form.subject}
                    onChange={(event) => updateForm("subject", event.target.value)}
                  />
                  {fieldError("subject")}
                </label>
                <label className={fieldClass("description")}>
                  <span id="task-description-label">Descrição</span>
                  <textarea
                    {...fieldProps("description")}
                    name="description"
                    maxLength={5000}
                    value={form.description}
                    onChange={(event) => updateForm("description", event.target.value)}
                  />
                  {fieldError("description")}
                </label>
                <label className={fieldClass("responsible")}>
                  <span id="task-responsible-label">Responsável</span>
                  <input
                    {...fieldProps("responsible")}
                    name="responsible"
                    maxLength={200}
                    value={form.responsible}
                    onChange={(event) => updateForm("responsible", event.target.value)}
                  />
                  {fieldError("responsible")}
                </label>
                <label className={fieldClass("scheduled_at")}>
                  <span id="task-scheduled_at-label">Data e hora *</span>
                  <input
                    {...fieldProps("scheduled_at")}
                    name="scheduled_at"
                    type="datetime-local"
                    required
                    value={form.scheduled_at}
                    onChange={(event) => updateForm("scheduled_at", event.target.value)}
                  />
                  {fieldError("scheduled_at")}
                </label>
                <label className={fieldClass("duration_minutes")}>
                  <span id="task-duration_minutes-label">Duração (minutos)</span>
                  <input
                    {...fieldProps("duration_minutes")}
                    name="duration_minutes"
                    type="number"
                    min="1"
                    step="1"
                    value={form.duration_minutes}
                    onChange={(event) => updateForm("duration_minutes", event.target.value)}
                  />
                  {fieldError("duration_minutes")}
                </label>
                <label className="form-field">
                  Contexto *
                  <select
                    value={form.context_type}
                    disabled={contextual}
                    required
                    onChange={(event) => {
                      const type = event.target.value as ContextType;
                      setFieldErrors((current) => ({ ...current, context_id: undefined }));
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
                <label className={fieldClass("context_id")}>
                  <span id="task-context_id-label">{contextLabels[form.context_type]} *</span>
                  <select
                    {...fieldProps("context_id")}
                    value={form.context_id}
                    disabled={contextual || references[form.context_type].length === 0}
                    required
                    onChange={(event) => {
                      setFieldErrors((current) => ({ ...current, context_id: undefined }));
                      setForm((current) => ({
                        ...current,
                        context_id: event.target.value,
                        related_contact_id: "",
                      }));
                    }}
                  >
                    <option value="">Selecione</option>
                    {contextual && form.context_id && (!currentOption || currentOption.is_active === false) && (
                      <option value={form.context_id}>{savedTask?.context_name ?? currentOption?.label ?? "Registro vinculado"}</option>
                    )}
                    {contextOptions
                      .filter((option) => option.is_active !== false)
                      .map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                  </select>
                  {fieldError("context_id")}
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
                onChange={(event) => { setPage(1); setDate(event.target.value); }}
              />
            </label>
            <label>
              <span>Status</span>
              <select
                aria-label="Filtrar por status"
                value={statusFilter}
                onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}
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
                onChange={(event) => { setPage(1); setTypeFilter(event.target.value); }}
              >
                <option value="">Todos</option>
                {taskTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            {contextFilter.fields}
            <span className="contact-count" aria-live="polite">{visibleTasks.length} tarefa(s) nesta página</span>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {referencesError && <p className="form-error" role="alert">{referencesError}</p>}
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
          ) : error || !visibleTasks.length ? null : (
            <TaskGrid tasks={visibleTasks} label="Lista de tarefas" onChanged={loadTasks} />
          )}
          {!loading && !error && (
            <nav className="opportunity-pagination" aria-label="Páginas de tarefas">
              <label className="pagination-size">
                <span>Tarefas por página</span>
                <select aria-label="Tarefas por página" value={pageSize}
                  onChange={(event) => { setPage(1); setPageSize(Number(event.target.value)); }}>
                  {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <button type="button" className="filter-button" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
              <span>Página {page}</span>
              <button type="button" className="filter-button" disabled={!hasMore || visibleTasks.length === 0} onClick={() => setPage(page + 1)}>Próxima</button>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
