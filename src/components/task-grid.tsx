import { TaskActions } from "@/components/task-actions";
import { taskContextLabels, taskContextName } from "@/components/task-context-filters";
import { taskTypeIcons } from "@/components/task-types";
import { formatBrazilDateTime } from "@/lib/brazil-date";
import type { TaskContext } from "@/lib/repositories/contracts";

export type TaskGridRow = {
  id: string;
  contact_type: string;
  subject: string;
  description?: string | null;
  responsible?: string | null;
  scheduled_at: string;
  duration_minutes?: number | null;
  status: string;
  display_status?: string;
  context: TaskContext;
  context_name?: string | null;
  company_name?: string | null;
  contact_name?: string | null;
  contact_description?: string | null;
};

export function TaskGrid({
  tasks,
  label,
  onChanged,
}: {
  tasks: TaskGridRow[];
  label: string;
  onChanged: () => void | Promise<void>;
}) {
  return (
    <div
      className="task-list-section"
      role="table"
      aria-label={label}
      tabIndex={0}
    >
      <div className="task-list-header" role="row">
        <span role="columnheader">Tarefa</span>
        <span role="columnheader">Contexto</span>
        <span role="columnheader">Data e hora</span>
        <span role="columnheader">Status</span>
        <span role="columnheader">Ações</span>
      </div>
      <div role="rowgroup">
        {tasks.map((task) => {
          const relatedName = taskContextName(task);
          return (
            <div className="contact-row task-row" role="row" key={task.id}>
              <div className="task-row-summary" role="cell" data-label="Tarefa">
                <span className="contact-list-avatar" aria-hidden="true">
                  {taskTypeIcons[task.contact_type] ?? taskTypeIcons.Tarefa}
                </span>
                <div className="contact-list-person">
                  <b>{task.subject}</b>
                  <span>{task.contact_type}{task.duration_minutes ? ` · ${task.duration_minutes} min` : ""}</span>
                  {task.description && <span>{task.description}</span>}
                  {task.responsible && <span>Responsável: {task.responsible}</span>}
                </div>
              </div>
              <div className="contact-list-company" role="cell" data-label="Contexto">
                <span>
                  <b>{relatedName}</b>
                  {task.contact_name && task.contact_name !== relatedName && (
                    <small>{task.contact_name}</small>
                  )}
                  {task.contact_description && <small>{task.contact_description}</small>}
                  <small>{taskContextLabels[task.context.type]}</small>
                </span>
              </div>
              <div role="cell" data-label="Data e hora">
                <time className="task-date" dateTime={task.scheduled_at}>
                  {formatBrazilDateTime(task.scheduled_at)}
                </time>
              </div>
              <div role="cell" data-label="Status">
                <span className="task-display-status">{task.display_status ?? task.status}</span>
              </div>
              <div role="cell" data-label="Ações">
                <TaskActions task={task} onChanged={onChanged} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
