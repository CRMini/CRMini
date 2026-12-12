import { getBrazilDateString } from "@/lib/brazil-date";
import type { LeadStatusHistoryEntry } from "@/lib/repositories/contracts";

function calendarDay(date: Date) {
  if (!Number.isFinite(date.getTime())) return NaN;
  // A diferença entre datas civis independe da duração real de cada dia.
  return Date.parse(getBrazilDateString(date)) / 86_400_000;
}

/** Eventos na ordem persistida (event_order), inclusive em caso de empate. */
export function leadDuration(
  events: LeadStatusHistoryEntry[],
  createdAt: string,
  now = new Date(),
) {
  const totals = new Map<string, number>();
  const first = events[0];
  let partial =
    !first ||
    first.to_status !== "Novo" ||
    Date.parse(first.changed_at) !== Date.parse(createdAt);
  const visits = events.map((event, index) => {
    const next = events[index + 1];
    const start = new Date(event.changed_at);
    const end =
      event.to_status === "Qualificado"
        ? start
        : next
          ? new Date(next.changed_at)
          : now;
    const days = calendarDay(end) - calendarDay(start);
    if (
      !Number.isFinite(days) ||
      end < start ||
      (next &&
        (next.event_order !== event.event_order + 1 ||
          next.from_status !== event.to_status))
    ) {
      partial = true;
      return { event, days: null };
    }
    totals.set(event.to_status, (totals.get(event.to_status) ?? 0) + days);
    return { event, days };
  });
  return { totals, visits, partial };
}
