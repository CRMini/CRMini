import { useEffect, useState } from "react";
import { formatBrazilDateTime, getBrazilDateString } from "@/lib/brazil-date";
import { leadDuration } from "@/lib/lead-duration";
import {
  LEAD_STATUSES,
  canTransitionLeadStatus,
  type LeadStatus,
} from "@/lib/lead-status";
import type { LeadStatusHistoryEntry } from "@/lib/repositories/contracts";
import LeadStatusDialog from "./lead-status-dialog";
import { useLeadList } from "./use-lead-list";

export type SavedLead = {
  id: string;
  company_name: string;
  created_at: string;
  status: LeadStatus;
  disqualification_reason: string | null;
};

const LEAD_RAIL_STATUSES = [
  "Novo",
  "Em contato",
  "Qualificando",
  "Reunião agendada",
  "Qualificado",
  "Desqualificado",
] satisfies readonly LeadStatus[];

function duration(days?: number | null) {
  return days == null ? "—" : `${days} ${days === 1 ? "dia" : "dias"}`;
}

export default function LeadProgress({
  lead,
  unsaved,
  saving,
}: {
  lead: SavedLead;
  unsaved: boolean;
  saving: boolean;
}) {
  const [status, setStatus] = useState(lead.status);
  const [reason, setReason] = useState(lead.disqualification_reason);
  const [target, setTarget] = useState<"Qualificado" | "Desqualificado" | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { rows, failed, reload } = useLeadList<LeadStatusHistoryEntry>(
    `/api/leads/${lead.id}/history`,
    status,
  );
  const [, setDay] = useState(() => getBrazilDateString());
  useEffect(() => {
    const timer = window.setInterval(
      () => setDay(getBrazilDateString()),
      60000,
    );
    return () => window.clearInterval(timer);
  }, []);
  const { visits, totals, partial } = leadDuration(rows ?? [], lead.created_at);

  async function select(next: LeadStatus) {
    setError("");
    if (next === "Desqualificado" || next === "Qualificado") {
      setTarget(next);
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`/api/leads/${lead.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!response.ok) {
        const body = await response.json();
        setError(body.error || "Não foi possível atualizar o status.");
        return;
      }
      setStatus(next);
    } catch {
      setError("Não foi possível atualizar o status.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="form-section lead-progress" aria-label="Status do lead">
      <div className="form-section-heading">
        <div>
          <h2>Status do lead</h2>
          <p aria-live="polite">
            {pending
              ? "Atualizando status..."
              : `Atual: ${status}${reason ? ` · Motivo: ${reason}` : ""}`}
          </p>
        </div>
      </div>
      <div className="lead-phases">
        {LEAD_RAIL_STATUSES.map((phase) => {
          const allowed =
            phase === "Qualificado"
              ? status !== phase
              : canTransitionLeadStatus(status, phase);
          return (
            <button
              key={phase}
              type="button"
              aria-label={`${phase} ${phase === status ? "atual, " : ""}${duration(totals.get(phase))}`}
              title={phase}
              className={`lead-phase${phase === status ? " lead-phase--current" : LEAD_STATUSES.indexOf(phase) < LEAD_STATUSES.indexOf(status) ? " lead-phase--completed" : ""}`}
              disabled={!allowed || pending || saving}
              aria-current={phase === status ? "step" : undefined}
              onClick={() => void select(phase)}
            >
              <strong className="lead-phase-name">{phase}</strong>
              <span>
                {phase === status && "Atual · "}
                {duration(totals.get(phase))}
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {failed ? (
        <p role="alert" className="form-error">
          Não foi possível carregar o histórico.{" "}
          <button type="button" className="text-link" onClick={reload}>
            Tentar novamente
          </button>
        </p>
      ) : !rows ? (
        <p role="status">Carregando histórico...</p>
      ) : !rows.length ? (
        <p>Sem histórico de status registrado.</p>
      ) : (
        <>
          {partial && (
            <p>
              Histórico parcial. Só os períodos registrados entram na contagem.
            </p>
          )}
          <details>
            <summary>Histórico de status ({visits.length})</summary>
            <p>
              Dias corridos em São Paulo. A régua soma todas as passagens por
              fase.
            </p>
            <ol className="lead-entries">
              {visits.map(({ event, days }) => (
                <li key={event.id}>
                  <strong>
                    {event.from_status && `${event.from_status} → `}
                    {event.to_status}
                  </strong>
                  {" · "}
                  {Number.isFinite(Date.parse(event.changed_at))
                    ? formatBrazilDateTime(event.changed_at)
                    : "Data não registrada"}
                  {" · "}
                  {duration(days)}
                  {event.disqualification_reason_snapshot &&
                    ` · Motivo: ${event.disqualification_reason_snapshot}`}
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
      {target && (
        <LeadStatusDialog
          lead={lead}
          target={target}
          inRecord
          unsaved={unsaved}
          onClose={() => setTarget(null)}
          onSaved={(value) => {
            setStatus(target);
            setReason(value ?? null);
            setTarget(null);
          }}
        />
      )}
    </section>
  );
}
