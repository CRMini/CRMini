import { useState, type FormEvent } from "react";
import { useAnimatedDialog } from "./use-animated-dialog";
import { formatBrazilDateTime } from "@/lib/brazil-date";
import {
  TASK_CONTACT_TYPES,
  type TaskDisplayStatus,
} from "@/lib/task-validation";
import type { SavedLead } from "./lead-progress";
import { useLeadList } from "./use-lead-list";

type Task = {
  id: string;
  contact_type: string;
  subject: string;
  scheduled_at: string;
  duration_minutes: number | null;
  display_status: TaskDisplayStatus;
};

const icons = {
  Tarefa: "📋",
  Ligar: "☎",
  Reunião: "👥",
  Almoço: "🍴",
  Visita: "📍",
  WhatsApp: "💬",
};

export function LeadTasks({
  lead,
  revision,
  onCreate,
}: {
  lead: SavedLead;
  revision: number;
  onCreate: () => void;
}) {
  const { rows, failed, reload } = useLeadList<Task>(
    `/api/tasks?lead_id=${encodeURIComponent(lead.id)}`,
    revision,
  );
  return (
    <div className="lead-tasks">
      <div className="form-section-heading">
        <h3>Tarefas</h3>
        <button type="button" className="filter-button" onClick={onCreate}>
          Criar Tarefa
        </button>
      </div>
      {revision > 0 && <p role="status">Tarefa criada.</p>}
      {failed ? (
        <p role="alert" className="form-error">
          Não foi possível carregar as tarefas.{" "}
          <button type="button" className="text-link" onClick={reload}>
            Tentar novamente
          </button>
        </p>
      ) : !rows ? (
        <p role="status">Carregando tarefas...</p>
      ) : !rows.length ? (
        <p>Nenhuma tarefa vinculada.</p>
      ) : (
        <ul
          className="lead-entries"
          aria-label="Tarefas do lead por criação, mais recentes primeiro"
          tabIndex={0}
        >
          {rows.map((task) => (
            <li key={task.id}>
              <strong>{task.subject}</strong>
              <div>
                {task.contact_type} · {task.display_status}
              </div>
              <time dateTime={task.scheduled_at}>
                {formatBrazilDateTime(task.scheduled_at)}
              </time>
              {task.duration_minutes && ` · ${task.duration_minutes} min`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LeadTaskDialog({
  lead,
  company,
  opportunity,
  onClose,
  onSaved,
}: {
  lead?: SavedLead;
  company?: { id: string; company_name: string };
  opportunity?: { id: string; company_id: string; company_name: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { dialog, close } = useAnimatedDialog();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const subject = String(data.get("subject")).trim();
    const description = String(data.get("description"));
    const scheduled = String(data.get("scheduled_at"));
    const minutes = data.get("duration_minutes");
    const invalid: Record<string, string> = {};
    if (!subject || subject.length > 200)
      invalid.subject = "Informe um assunto (até 200 caracteres).";
    if (description.length > 5000)
      invalid.description = "Use até 5.000 caracteres.";
    if (!scheduled) invalid.scheduled_at = "Informe a data e a hora.";
    if (minutes && (!Number.isInteger(Number(minutes)) || Number(minutes) <= 0))
      invalid.duration_minutes = "Informe minutos inteiros positivos.";
    setErrors(invalid);
    setError("");
    if (Object.keys(invalid).length) return;
    setSaving(true);
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: opportunity
            ? { type: "opportunity", id: opportunity.id }
            : company
            ? { type: "company", id: company.id }
            : { type: "lead", id: lead!.id },
          contact_type: data.get("contact_type"),
          subject,
          description,
          scheduled_at: new Date(`${scheduled}-03:00`).toISOString(),
          duration_minutes: minutes ? Number(minutes) : null,
        }),
      });
      if (!response.ok) {
        const body = await response.json();
        setError(body.error || "Não foi possível cadastrar a tarefa.");
        return;
      }
      close(onSaved);
    } catch {
      setError("Não foi possível cadastrar a tarefa.");
    } finally {
      setSaving(false);
    }
  }

  function field(name: string, label: string, type: string, required = false) {
    const id = `lead-task-${name}`;
    const props = {
      name,
      id,
      required,
      "aria-invalid": errors[name] ? true : undefined,
      "aria-describedby": errors[name] ? `${id}-error` : undefined,
    };
    return (
      <div className={`form-field${errors[name] ? " has-error" : ""}`}>
        <label htmlFor={id}>
          {label}
          {required && " *"}
        </label>
        {type === "textarea" ? (
          <textarea {...props} rows={3} />
        ) : (
          <input {...props} type={type} />
        )}
        {errors[name] && (
          <span role="alert" className="form-field-error" id={`${id}-error`}>
            {errors[name]}
          </span>
        )}
      </div>
    );
  }

  return (
    <dialog
      className="lead-status-dialog"
      aria-labelledby="lead-task-title"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) close(onClose);
      }}
    >
      <form className="client-form" noValidate onSubmit={save}>
        <h2 id="lead-task-title">Criar Tarefa</h2>
        <div className="form-grid">
          <label className="form-field">
            Empresa
            <input readOnly value={(opportunity ?? company ?? lead)?.company_name ?? ""} />
          </label>
        </div>
        <div className="form-grid">
          <label className="form-field">
            Tipo *
            <select name="contact_type" required>
              {TASK_CONTACT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {icons[type]} {type}
                </option>
              ))}
            </select>
          </label>
          {field("subject", "Assunto", "textarea", true)}
          {field("description", "Descrição", "textarea")}
          {field(
            "scheduled_at",
            "Data e hora da interação (São Paulo)",
            "datetime-local",
            true,
          )}
          {field("duration_minutes", "Duração (minutos)", "number")}
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="lead-conversion-actions">
          <button
            type="button"
            className="filter-button"
            onClick={() => close(onClose)}
            disabled={saving}
          >
            Cancelar
          </button>
          <button className="primary-button" disabled={saving}>
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
