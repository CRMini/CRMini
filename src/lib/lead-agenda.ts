/** Datas reais de tarefas Agendada; Comunicação não é fallback de agenda. */
export type LeadAgenda = {
  id: string;
  company_name: string;
  trade_name: string | null;
  next_activity_at?: string | null;
  meeting_at?: string | null;
};

function timestamp(value: string | null | undefined): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : Infinity;
}

export function leadAgendaTime(lead: LeadAgenda): number {
  return Math.min(timestamp(lead.next_activity_at), timestamp(lead.meeting_at));
}

const companyOrder = new Intl.Collator("pt-BR", { sensitivity: "base" });

/** Sem data ao final; empates por nome fantasia/razão social e ID. */
export function compareLeadAgenda(a: LeadAgenda, b: LeadAgenda): number {
  const first = leadAgendaTime(a);
  const second = leadAgendaTime(b);
  if (first !== second) return first < second ? -1 : 1;
  return (
    companyOrder.compare(
      a.trade_name?.trim() || a.company_name,
      b.trade_name?.trim() || b.company_name,
    ) || a.id.localeCompare(b.id)
  );
}
