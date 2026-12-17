"use client";

import Link from "next/link";
import Breadcrumbs from "@/components/breadcrumbs";
import EmptyState from "@/components/empty-state";
import { useEffect, useState } from "react";
import { formatBrazilDateTime } from "@/lib/brazil-date";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/lead-status";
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
  contact_first_name: string | null;
  contact_last_name: string | null;
  contact_email: string | null;
  status: LeadStatus;
  next_activity_at?: string | null;
  meeting_at?: string | null;
  lead_source: string | null;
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set("search", query.trim());
      for (const item of statuses) params.append("status", item);
      if (view === "grid") {
        params.set("paginated", "1");
        params.set("page", String(page));
        params.set("pageSize", String(pageSize));
      }
      fetch(`/api/leads${params.size ? `?${params}` : ""}`)
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error || "Falha ao carregar leads.");
          if (active) {
            if (view === "grid" && data.items.length === 0 && page > 1) {
              setPage(page - 1);
            } else {
              setLeads(view === "grid" ? data.items : data);
              if (view === "grid") setHasMore(data.hasMore);
              setError("");
            }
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
  }, [query, statuses, view, page, pageSize]);

  const hasFilter = query.trim() !== "" || statuses.length > 0;

  function toggleStatus(status: string) {
    setPage(1);
    setStatuses((current) =>
      current.includes(status)
        ? current.filter((item) => item !== status)
        : [...current, status],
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
            onChange={(event) => {
              setPage(1);
              setQuery(event.target.value);
            }}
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
            onClick={() => {
              setPage(1);
              setView("grid");
            }}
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
        <span className="contact-count">
          {view === "grid"
            ? `${leads.length} lead(s) nesta página`
            : `${leads.length} lead(s)`}
        </span>
        {view === "grid" && (
          <label>
            <span>Leads por página</span>
            <select
              aria-label="Leads por página"
              value={pageSize}
              onChange={(event) => {
                setPage(1);
                setPageSize(Number(event.target.value));
              }}
            >
              {[25, 50, 100].map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </label>
        )}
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
                    <div className="lead-card-company">
                      <b>{lead.trade_name || lead.company_name}</b>
                      {lead.trade_name && <small>{lead.company_name}</small>}
                    </div>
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
                    <Link
                      className="lead-row-link"
                      href={`/leads/${lead.id}/editar`}
                      aria-label={`Abrir edição do lead ${lead.company_name}`}
                    />
                    <p className="lead-readonly-status">Status: {lead.status}</p>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {view === "grid" && !loading && !error && leads.length > 0 && (
        <nav className="opportunity-pagination" aria-label="Páginas de leads">
          <button type="button" className="filter-button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Anterior
          </button>
          <span>Página {page}</span>
          <button type="button" className="filter-button" disabled={!hasMore} onClick={() => setPage(page + 1)}>
            Próxima
          </button>
        </nav>
      )}
    </main>
  );
}
