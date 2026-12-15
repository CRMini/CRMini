"use client";

import { useState } from "react";
import { RowActionButton, RowActionLink } from "@/components/row-action";

export function TaskActions({
  task,
  onChanged,
}: {
  task: { id: string; subject: string; status: string };
  onChanged: () => void | Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function changeStatus(status: "Concluída" | "Cancelada") {
    if (pending || (status === "Cancelada" && !window.confirm(`Cancelar a tarefa “${task.subject}”?`))) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Não foi possível alterar a tarefa.");
      }
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar a tarefa.");
    } finally {
      setPending(false);
    }
  }

  if (task.status !== "Agendada") return null;
  return (
    <>
      <div className="task-row-actions">
        <RowActionLink
          href={`/tarefas/${encodeURIComponent(task.id)}/editar`}
          icon="✎"
          label={`Editar tarefa ${task.subject}`}
        />
        <RowActionButton
          icon="✓"
          label={`Encerrar tarefa ${task.subject}`}
          onClick={() => void changeStatus("Concluída")}
          disabled={pending}
        />
        <RowActionButton
          icon="⊘"
          label={`Cancelar tarefa ${task.subject}`}
          tone="danger"
          onClick={() => void changeStatus("Cancelada")}
          disabled={pending}
        />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </>
  );
}
