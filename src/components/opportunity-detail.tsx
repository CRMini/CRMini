"use client";

import Link from "next/link";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import Breadcrumbs from "@/components/breadcrumbs";
import DetailItem from "@/components/detail-item";
import EventTimeline from "@/components/event-timeline";
import { LeadTaskDialog } from "@/components/lead-tasks";
import { useLeadList } from "@/components/use-lead-list";
import { formatBrazilDate } from "@/lib/brazil-date";
import { formatBrazilDateTime } from "@/lib/brazil-date";

type Opportunity = {
  id: string;
  name: string;
  company_id: string;
  contact_id: string;
  company_name: string;
  contact_name: string;
  status: string;
  loss_reason?: string | null;
  value?: string | null;
  currency: string;
  service_type?: string | null;
  technology?: string | null;
  resources?: string | null;
  budget?: string | null;
  budget_currency?: string | null;
  notes?: string | null;
  customer_need?: string | null;
  offered_solution?: string | null;
  project_hours?: string | null;
  recurring_revenue?: number;
  opened_at: string;
  expected_close_at?: string | null;
};

const breadcrumbs = [
  { label: "Meu espaço", href: "/" },
  { label: "Oportunidades", href: "/oportunidades" },
  { label: "Detalhes da oportunidade" },
];

const detailTabs = [
  { id: "history", label: "Histórico" },
  { id: "tasks", label: "Tarefas" },
  { id: "opportunity", label: "Dados da oportunidade" },
] as const;
type DetailTab = (typeof detailTabs)[number]["id"];

function formatMoney(value?: string | null, currency?: string | null) {
  if (value == null || value === "") return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return `${currency ?? ""} ${value}`.trim();
  return `${currency ?? ""} ${amount
    .toLocaleString("pt-BR", { minimumFractionDigits: 2 })
    .trim()}`.trim();
}

function formatHours(value?: string | null) {
  if (value == null || value === "") return "—";
  const hours = Number(value);
  if (!Number.isFinite(hours)) return String(value);
  return `${hours.toLocaleString("pt-BR")} h`;
}

function statusTone(status: string) {
  if (status === "Ganha") return "won";
  if (status === "Perdida") return "lost";
  return "open";
}

function statusLabel(opportunity: Opportunity) {
  return opportunity.loss_reason
    ? `${opportunity.status} — ${opportunity.loss_reason}`
    : opportunity.status;
}

export default function OpportunityDetail({ id }: { id: string }) {
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<DetailTab>("history");
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskRevision, setTaskRevision] = useState(0);
  const tabsId = useId();
  const tasks = useLeadList<{
    id: string;
    subject: string;
    display_status: string;
    scheduled_at: string;
  }>(`/api/tasks?opportunity_id=${encodeURIComponent(id)}`, taskRevision);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError("");
    setActiveTab("history");

    fetch(`/api/opportunities/${id}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(
            result.error || "Não foi possível carregar a oportunidade.",
          );
        if (active) {
          setOpportunity(result);
          setError("");
        }
      })
      .catch((reason: Error) => {
        if (active)
          setError(
            reason.message || "Não foi possível carregar a oportunidade.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % detailTabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + detailTabs.length) % detailTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = detailTabs.length - 1;
    else return;

    event.preventDefault();
    setActiveTab(detailTabs[nextIndex].id);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
  }

  return (
    <main className="records-page">
      <Breadcrumbs items={breadcrumbs} />
      {loading ? (
        <p role="status">Carregando oportunidade...</p>
      ) : error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : opportunity ? (
        <>
          <header className="records-header opportunity-detail-header">
            <div>
              <p className="eyebrow">OPORTUNIDADE</p>
              <div className="opportunity-detail-heading">
                <h1>{opportunity.name}</h1>
                <span
                  className={`opportunity-status-badge opportunity-status-badge--${statusTone(opportunity.status)}`}
                >
                  {statusLabel(opportunity)}
                </span>
              </div>
              <p className="subheading">
                {opportunity.company_name} · {opportunity.contact_name}
              </p>
            </div>
            <div className="opportunity-detail-actions">
              <Link className="text-link" href="/oportunidades">
                ← Voltar
              </Link>
              <Link
                className="primary-button"
                href={`/oportunidades/${id}/editar`}
              >
                Editar oportunidade
              </Link>
            </div>
          </header>
          <div className="company-detail-tabs" role="tablist" aria-label="Seções da oportunidade">
            {detailTabs.map((tab, index) => (
              <button
                key={tab.id}
                id={`${tabsId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-controls={`${tabsId}-panel-${tab.id}`}
                aria-selected={activeTab === tab.id}
                tabIndex={activeTab === tab.id ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div id={`${tabsId}-panel-history`} role="tabpanel" aria-labelledby={`${tabsId}-tab-history`} tabIndex={0} hidden={activeTab !== "history"} className="detail-sections">
            <EventTimeline
              clientId={opportunity.company_id}
              opportunityId={opportunity.id}
              lockOpportunity
              contacts={[
                {
                  id: opportunity.contact_id,
                  full_name: opportunity.contact_name,
                },
              ]}
            />
          </div>
          <div id={`${tabsId}-panel-tasks`} role="tabpanel" aria-labelledby={`${tabsId}-tab-tasks`} tabIndex={0} hidden={activeTab !== "tasks"} className="detail-sections">
            <section className="form-section">
              <div className="form-section-heading">
                <h2>Tarefas</h2>
                <button type="button" className="filter-button" onClick={() => setTaskDialogOpen(true)}>
                  Criar Tarefa
                </button>
              </div>
              {tasks.failed ? (
                <p role="alert" className="form-error">Não foi possível carregar as tarefas.{" "}
                  <button type="button" className="text-link" onClick={tasks.reload}>Tentar novamente</button>
                </p>
              ) : !tasks.rows ? (
                <p role="status">Carregando tarefas...</p>
              ) : tasks.rows.length === 0 ? (
                <p>Nenhuma tarefa vinculada.</p>
              ) : (
                <ul className="lead-entries" aria-label="Tarefas da oportunidade por criação, mais recentes primeiro" tabIndex={0}>
                  {tasks.rows.map((task) => (
                    <li key={task.id}>
                      <strong>{task.subject}</strong>
                      <div>{task.display_status}</div>
                      <time dateTime={task.scheduled_at}>{formatBrazilDateTime(task.scheduled_at)}</time>
                      <div><Link className="text-link" href={`/tarefas/${task.id}/editar`}>Editar tarefa {task.subject}</Link></div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <div id={`${tabsId}-panel-opportunity`} role="tabpanel" aria-labelledby={`${tabsId}-tab-opportunity`} tabIndex={0} hidden={activeTab !== "opportunity"} className="detail-sections">
            <section className="form-section">
              <div className="form-section-heading">
                <div>
                  <h2>Dados da oportunidade</h2>
                  <p>Informações comerciais e datas do negócio.</p>
                </div>
              </div>
              <div className="detail-grid">
                <DetailItem label="Status" value={statusLabel(opportunity)} />
                <DetailItem
                  label="Valor"
                  value={formatMoney(opportunity.value, opportunity.currency)}
                />
                <DetailItem
                  label="Orçamento da empresa"
                  value={formatMoney(
                    opportunity.budget,
                    opportunity.budget_currency,
                  )}
                />
                <DetailItem
                  label="Tipo do serviço"
                  value={opportunity.service_type}
                />
                <DetailItem label="Tecnologia" value={opportunity.technology} />
                <DetailItem label="Receita recorrente" value={opportunity.recurring_revenue ? "Sim" : "Não"} />
                <DetailItem
                  label="Tempo de projeto"
                  value={formatHours(opportunity.project_hours)}
                />
                <DetailItem
                  label="Abertura"
                  value={formatBrazilDate(opportunity.opened_at)}
                />
                <DetailItem
                  label="Previsão de fechamento"
                  value={formatBrazilDate(opportunity.expected_close_at)}
                />
                <DetailItem label="Empresa" value={opportunity.company_name} />
                <DetailItem label="Contato" value={opportunity.contact_name} />
                {opportunity.status === "Perdida" && (
                  <DetailItem
                    label="Motivo da perda"
                    value={opportunity.loss_reason}
                  />
                )}
              </div>
            </section>
            <section className="form-section">
              <div className="form-section-heading">
                <div>
                  <h2>Detalhes</h2>
                  <p>Necessidade, solução e anotações do negócio.</p>
                </div>
              </div>
              <div className="detail-text-grid">
                <div className="detail-text">
                  <b>Necessidade da empresa</b>
                  <p>{opportunity.customer_need || "—"}</p>
                </div>
                <div className="detail-text">
                  <b>Solução ofertada</b>
                  <p>{opportunity.offered_solution || "—"}</p>
                </div>
                <div className="detail-text">
                  <b>Recursos</b>
                  <p>{opportunity.resources || "—"}</p>
                </div>
                <div className="detail-text">
                  <b>Observações</b>
                  <p>{opportunity.notes || "—"}</p>
                </div>
              </div>
            </section>
          </div>
        </>
      ) : null}
      {taskDialogOpen && opportunity && (
        <LeadTaskDialog
          opportunity={{ id: opportunity.id, company_id: opportunity.company_id, company_name: opportunity.company_name }}
          onClose={() => setTaskDialogOpen(false)}
          onSaved={() => {
            setTaskDialogOpen(false);
            setTaskRevision((revision) => revision + 1);
          }}
        />
      )}
    </main>
  );
}
