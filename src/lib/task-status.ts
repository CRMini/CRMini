/**
 * Estado derivado das tarefas.
 *
 * `Atrasada` nunca é persistida: ela é calculada a partir de `scheduled_at`,
 * que é um instante UTC ISO-8601. A comparação é feita entre instantes, sem
 * conversão de fuso — a interface já grava o horário civil de São Paulo como
 * instante correspondente.
 */

export type TaskLike = {
  status: string;
  scheduled_at: string;
};

function scheduledTime(task: TaskLike): number | null {
  const time = Date.parse(task.scheduled_at);
  return Number.isFinite(time) ? time : null;
}

/** Indica se o agendamento da tarefa já passou em relação a `now`. */
export function isOverdue(task: TaskLike, now: Date = new Date()): boolean {
  const time = scheduledTime(task);
  return time !== null && time < now.getTime();
}

/**
 * Devolve o status exibido para a tarefa: `Atrasada` somente quando ela ainda
 * está `Agendada` e vencida. Qualquer outro status armazenado é devolvido
 * intacto, mesmo com o agendamento no passado.
 */
export function taskDisplayStatus(
  task: TaskLike,
  now: Date = new Date(),
): string {
  if (task.status === "Agendada" && isOverdue(task, now)) return "Atrasada";
  return task.status;
}
