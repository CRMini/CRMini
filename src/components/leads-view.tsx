"use client";

import Link from "next/link";
import Breadcrumbs from "@/components/breadcrumbs";
import EmptyState from "@/components/empty-state";
import { RowActionLink } from "@/components/row-action";
import LeadStatusDialog from "@/components/lead-status-dialog";
import { useEffect, useState } from "react";
import { formatBrazilDateTime } from "@/lib/brazil-date";
import {
  LEAD_STATUSES,
  allowedLeadStatusTransitions,
  type LeadStatus,
} from "@/lib/lead-status";
import { compareLeadAgenda } from "@/lib/lead-agenda";

const KANBAN_STATUSES = [
  "Novo",
  "Em contato",
  "Qualificando",
  "Reunião agendada",
  "Qualificado",
  "Desqualificado",
] satisfies readonly LeadStatus[];

type Lead = {
  id: string;
  company_name: string;
  trade_name: string;
  tax_id: string;
  contact_first_name: string | null;
  contact_last_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  status: LeadStatus;
  next_activity_at?: string | null;
  meeting_at?: string | null;
  lead_source: string | null;
  industry: string | null;
  segment: string | null;
  city: string | null;
  country: string | null;
  updated_at: string;
};

function contactName(lead: Lead): string {
  const name = [lead.contact_first_name, lead.contact_last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  return name || "Contato não informado";
}

function companyInitials(lead: Lead): string {
  return lead.company_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export default function LeadsView() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [query, setQuery] = useState("");
  const [statuses, setStatuses] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"grid" | "kanban">("grid");
  const [revision, setRevision] = useState(0);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [pending, setPending] = useState<{
    lead: Lead;
    target: "Qualificado" | "Desqualificado";
  } | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set("search", query.trim());
      for (const item of statuses) params.append("status", item);
      fetch(`/api/leads${params.size ? `?${params}` : ""}`)
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error || "Falha ao carregar leads.");
          if (active) {
            setLeads(data);
            setError("");
          }
        })
        .catch((reason: Error) => {
          if (active) setError(reason.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    if (!query && !statuses.length) load();
    else {
      const timer = setTimeout(load, 200);
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }
    return () => {
      active = false;
    };
  }, [query, statuses, revision]);

  const hasFilter = query.trim() !== "" || statuses.length > 0;

  function toggleStatus(status: string) {
    setStatuses((current) =>
      current.includes(status)
        ? current.filter((item) => item !== status)
        : [...current, status],
    );
  }

  async function changeStatus(lead: Lead, target: LeadStatus) {
    if (target === lead.status || savingId) return;
    setStatusError(null);
    if (target === "Qualificado" || target === "Desqualificado") {
      setPending({ lead, target });
      return;
    }
    setSavingId(lead.id);
    try {
      const response = await fetch(`/api/leads/${lead.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: target }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Não foi possível salvar o status.");
      setRevision((current) => current + 1);
    } catch (failure) {
      setStatusError({
        id: lead.id,
        message:
          failure instanceof Error
            ? failure.message
            : "Não foi possível salvar o status.",
      });
    } finally {
      setSavingId(null);
    }
  }

  function statusControl(lead: Lead) {
    const message = statusError?.id === lead.id ? statusError.message : "";
    return (
      <div
        className={`form-field lead-status-control${message ? " has-error" : ""}`}
      >
        <label htmlFor={`lead-status-${lead.id}`}>Status</label>
        <select
          id={`lead-status-${lead.id}`}
          aria-label={`Status do lead ${lead.company_name}`}
          value={lead.status}
          disabled={lead.status === "Qualificado" || savingId !== null}
          onChange={(event) =>
            void changeStatus(lead, event.target.value as LeadStatus)
          }
          aria-invalid={message ? true : undefined}
          aria-describedby={
            message ? `lead-status-error-${lead.id}` : undefined
          }
        >
          <option value={lead.status}>{lead.status}</option>
          {allowedLeadStatusTransitions(lead.status).map((status) => (
            <option key={status}>{status}</option>
          ))}
          {lead.status !== "Qualificado" && <option>Qualificado</option>}
        </select>
        {savingId === lead.id && (
          <small role="status">Salvando status...</small>
        )}
        {message && (
          <span
            id={`lead-status-error-${lead.id}`}
            className="form-field-error"
            role="alert"
          >
            {message}
          </span>
        )}
      </div>
    );
  }

  function companyLink(lead: Lead, field?: "company_name" | "trade_name") {
    return (
      <Link
        className="text-link"
        href={`/leads/${lead.id}/editar`}
        aria-label={
          field === "trade_name"
            ? `Abrir edição pelo nome fantasia ${lead.trade_name || lead.company_name}`
            : `Abrir edição do lead ${lead.company_name}`
        }
      >
        {field ? (
          <b>{lead[field] || "Não informado"}</b>
        ) : (
          <>
            <b>{lead.trade_name || lead.company_name}</b>
            {lead.trade_name && <small>{lead.company_name}</small>}
          </>
        )}
      </Link>
    );
  }

  function editLink(lead: Lead) {
    return (
      <RowActionLink
        href={`/leads/${lead.id}/editar`}
        icon="✎"
        label={`Editar lead ${lead.company_name}`}
      />
    );
  }

  return (
    <main className="records-page">
      <Breadcrumbs
        items={[{ label: "Meu espaço", href: "/" }, { label: "Leads" }]}
      />
      <header className="records-header">
        <div>
          <p className="eyebrow">RELACIONAMENTO</p>
          <h1>Leads</h1>
          <p className="subheading">
            Empresas em qualificação comercial antes de virarem clientes.
          </p>
        </div>
        <Link className="primary-button" href="/leads/novo">
          ＋ Novo lead
        </Link>
      </header>
      <div className="contact-filters lead-filters">
        <label>
          <span>Buscar leads</span>
          <input
            aria-label="Buscar leads"
            placeholder="Buscar por empresa, nome fantasia, contato ou CNPJ..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <details className="lead-status-filter">
          <summary className="filter-button">
            Status
            {statuses.length > 0 && ` (${statuses.length})`}
          </summary>
          <div
            className="lead-status-options"
            role="group"
            aria-label="Status do lead"
          >
            {LEAD_STATUSES.map((item) => (
              <label key={item} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={statuses.includes(item)}
                  onChange={() => toggleStatus(item)}
                />
                {item}
              </label>
            ))}
          </div>
        </details>
        <div
          className="lead-view-toggle"
          role="group"
          aria-label="Visualização dos leads"
        >
          <button
            type="button"
            className="filter-button"
            aria-pressed={view === "grid"}
            onClick={() => setView("grid")}
          >
            Grid
          </button>
          <button
            type="button"
            className="filter-button"
            aria-pressed={view === "kanban"}
            onClick={() => setView("kanban")}
          >
            Kanban
          </button>
        </div>
        <span className="contact-count">{leads.length} lead(s)</span>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Carregando leads...</p>
      ) : error ? null : !leads.length ? (
        hasFilter ? (
          <EmptyState
            icon="◎"
            title="Nenhum lead encontrado"
            description="Experimente ajustar a busca ou o filtro de status."
          />
        ) : (
          <EmptyState
            icon="◎"
            title="Nenhum lead cadastrado"
            description="Quando você começar o cadastro, os leads em qualificação aparecerão aqui."
            action={
              <Link className="text-link" href="/leads/novo">
                Cadastrar primeiro lead →
              </Link>
            }
          />
        )
      ) : view === "grid" ? (
        <div className="contact-list lead-grid" role="table" aria-label="Leads">
          <div className="lead-grid-header" role="row">
            <span aria-hidden="true" />
            {[
              "Razão social",
              "Nome fantasia",
              "Contato",
              "Status",
              "Origem",
              "Atualizado em",
              "Proprietário",
            ].map((label) => (
              <span role="columnheader" key={label}>
                {label}
              </span>
            ))}
          </div>
          {leads.map((lead) => (
            <article className="contact-row lead-row" role="row" key={lead.id}>
              <div className="lead-avatar-cell" role="cell">
                <div className="contact-list-avatar" aria-hidden="true">
                  {companyInitials(lead)}
                </div>
              </div>
              <div
                className="contact-list-company"
                role="cell"
                data-label="Razão social"
              >
                {companyLink(lead, "company_name")}
              </div>
              <div
                className="contact-list-company"
                role="cell"
                data-label="Nome fantasia"
              >
                {companyLink(lead, "trade_name")}
              </div>
              <div
                className="contact-list-person"
                role="cell"
                data-label="Contato"
              >
                <b>{contactName(lead)}</b>
                <small>{lead.contact_email || "—"}</small>
              </div>
              <span
                role="cell"
                data-label="Status"
                className="lead-readonly-status"
              >
                {lead.status}
              </span>
              <div className="contact-list-details" role="presentation">
                <span role="cell" data-label="Origem">
                  {lead.lead_source || "—"}
                </span>
                <span role="cell" data-label="Atualizado em">
                  {formatBrazilDateTime(lead.updated_at)}
                </span>
                <span role="cell" data-label="Proprietário">
                  Não disponível
                </span>
              </div>
              <Link
                className="lead-row-link"
                href={`/leads/${lead.id}/editar`}
                aria-hidden="true"
                tabIndex={-1}
              />
            </article>
          ))}
        </div>
      ) : (
        <div
          className="lead-kanban"
          role="region"
          aria-label="Kanban de leads"
          tabIndex={0}
        >
          {KANBAN_STATUSES.map((status) => {
            const cards = leads
              .filter((lead) => lead.status === status)
              .sort(compareLeadAgenda);
            return (
              <section
                className="lead-kanban-column"
                key={status}
                aria-label={status}
              >
                <h2>
                  {status} <small>({cards.length})</small>
                </h2>
                {!cards.length && <p>Nenhum lead neste status.</p>}
                {cards.map((lead) => (
                  <article
                    className="lead-kanban-card"
                    key={lead.id}
                    aria-label={lead.trade_name || lead.company_name}
                  >
                    {companyLink(lead)}
                    <p>{contactName(lead)}</p>
                    <dl>
                      <div>
                        <dt>Último contato</dt>
                        <dd>Não registrado</dd>
                      </div>
                      <div>
                        <dt>Reunião</dt>
                        <dd>
                          {lead.meeting_at
                            ? formatBrazilDateTime(lead.meeting_at)
                            : "Não agendada"}
                        </dd>
                      </div>
                      <div>
                        <dt>Próxima atividade</dt>
                        <dd>
                          {lead.next_activity_at
                            ? formatBrazilDateTime(lead.next_activity_at)
                            : "Sem atividade agendada"}
                        </dd>
                      </div>
                    </dl>
                    {statusControl(lead)}
                    <span className="contact-row-actions">
                      {editLink(lead)}
                    </span>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {pending && (
        <LeadStatusDialog
          lead={pending.lead}
          target={pending.target}
          onClose={() => setPending(null)}
          onSaved={() => {
            setPending(null);
            setRevision((current) => current + 1);
          }}
        />
      )}
    </main>
  );
}
