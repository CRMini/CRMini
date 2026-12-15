"use client";

import EmptyState from "./empty-state";
import { useTaskContextFilters } from "./task-context-filters";
import { TaskGrid, type TaskGridRow } from "./task-grid";
import { useLeadList } from "./use-lead-list";

export function ContextualTaskList({
  url,
  revision,
  label,
  aggregate = false,
  onChanged,
}: {
  url: string;
  revision: number;
  label: string;
  aggregate?: boolean;
  onChanged?: () => void;
}) {
  const { rows, failed, reload } = useLeadList<TaskGridRow>(url, revision);
  const filters = useTaskContextFilters(rows ?? []);
  if (failed) return (
    <p role="alert" className="form-error">
      Não foi possível carregar as tarefas.{" "}
      <button type="button" className="text-link" onClick={reload}>Tentar novamente</button>
    </p>
  );
  if (!rows) return <p role="status">Carregando tarefas...</p>;
  if (!rows.length) return (
    <EmptyState icon="✓" title="Nenhuma tarefa vinculada." description="As tarefas deste registro aparecerão aqui." />
  );
  const visibleTasks = aggregate ? filters.rows : rows;
  return (
    <>
      {aggregate && (
        <div className="contact-filters task-filters">
          {filters.fields}
          <span className="contact-count">{visibleTasks.length} tarefa(s)</span>
        </div>
      )}
      {!visibleTasks.length ? (
        <EmptyState icon="✓" title="Nenhuma tarefa corresponde aos filtros." description="Ajuste os filtros para ver outras tarefas." />
      ) : (
        <TaskGrid tasks={visibleTasks} label={label} onChanged={onChanged ?? reload} />
      )}
    </>
  );
}
