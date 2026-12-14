"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import Breadcrumbs from "@/components/breadcrumbs";
import DetailItem from "@/components/detail-item";
import EventTimeline from "@/components/event-timeline";
import { LeadTaskDialog } from "@/components/lead-tasks";
import { useLeadList } from "@/components/use-lead-list";
import { formatBrazilDateTime } from "@/lib/brazil-date";
import { formatBrazilDate } from "@/lib/brazil-date";
import { formatCepForDisplay, formatCnpjForDisplay } from "@/lib/masks";
import { formatPhoneForDisplay } from "@/lib/phone";

type Contact = {
  id: string;
  full_name: string;
  job_title?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  birthday?: string | null;
  linkedin_url?: string | null;
  is_primary?: boolean;
  is_active?: boolean;
};

type Company = {
  id: string;
  company_name: string;
  trade_name?: string | null;
  tax_id?: string | null;
  industry?: string | null;
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  postal_code?: string | null;
  street?: string | null;
  street_number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  notes?: string | null;
  description?: string | null;
  logo_path?: string | null;
  is_active?: boolean;
  contacts?: Contact[];
};

const breadcrumbs = [
  { label: "Meu espaço", href: "/" },
  { label: "Empresas", href: "/empresas" },
  { label: "Detalhes da empresa" },
];

const detailTabs = [
  { id: "history", label: "Histórico de Contato" },
  { id: "tasks", label: "Tarefas" },
  { id: "company", label: "Dados da empresa" },
] as const;
type DetailTab = (typeof detailTabs)[number]["id"];

function ContactCard({ contact }: { contact: Contact }) {
  return (
    <article className="client-detail-contact">
      <div className="client-detail-contact-heading">
        <b>{contact.full_name}</b>
        {contact.is_primary && (
          <span className="client-detail-badge">Principal</span>
        )}
      </div>
      {contact.job_title && <small>{contact.job_title}</small>}
      <div className="client-detail-contact-meta">
        <span>
          <b>E-mail</b>
          {contact.email || "—"}
        </span>
        <span>
          <b>Telefone</b>
          {formatPhoneForDisplay(contact.phone) || "—"}
        </span>
        <span>
          <b>Celular</b>
          {formatPhoneForDisplay(contact.mobile) || "—"}
        </span>
        <span>
          <b>Aniversário</b>
          {formatBrazilDate(contact.birthday)}
        </span>
        <span>
          <b>LinkedIn</b>
          {contact.linkedin_url ? (
            <a
              className="text-link"
              href={contact.linkedin_url}
              target="_blank"
              rel="noreferrer"
              aria-label={`LinkedIn de ${contact.full_name}`}
            >
              LinkedIn
            </a>
          ) : (
            "—"
          )}
        </span>
      </div>
    </article>
  );
}

export default function CompanyDetail({ id }: { id: string }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskRevision, setTaskRevision] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTab>("history");
  const tabsId = useId();
  const tasks = useLeadList<{
    id: string;
    subject: string;
    display_status: string;
    scheduled_at: string;
  }>(`/api/tasks?company_id=${encodeURIComponent(id)}`, taskRevision);

  useEffect(() => {
    let active = true;

    setActiveTab("history");
    setLoading(true);
    setError("");

    fetch(`/api/companies/${id}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(
            result.error || "Não foi possível carregar a empresa.",
          );
        if (active) {
          setCompany(result);
          setError("");
        }
      })
      .catch((reason: Error) => {
        if (active)
          setError(reason.message || "Não foi possível carregar a empresa.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const contacts = (company?.contacts ?? []).filter(
    (contact) => contact.is_active !== false,
  );
  const subtitle =
    [company?.trade_name, company?.industry].filter(Boolean).join(" · ") ||
    "Dados cadastrais da empresa.";

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % detailTabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + detailTabs.length) % detailTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = detailTabs.length - 1;
    else return;

    event.preventDefault();
    setActiveTab(detailTabs[nextIndex].id);
    const tablist = event.currentTarget.parentElement;
    tablist
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [nextIndex]?.focus();
  }

  return (
    <main className="records-page">
      <Breadcrumbs items={breadcrumbs} />
      {loading ? (
        <p role="status">Carregando empresa...</p>
      ) : error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : company ? (
        <>
          <header className="records-header client-detail-header">
            <div className="client-detail-identity">
              <div className="client-detail-logo">
                {company.logo_path ? (
                  <Image
                    src={company.logo_path}
                    alt={`Logo ${company.company_name}`}
                    width={64}
                    height={64}
                    unoptimized
                  />
                ) : (
                  <span aria-hidden="true">
                    {company.company_name.slice(0, 2).toUpperCase()}
                  </span>
                )}
              </div>
              <div>
                <p className="eyebrow">EMPRESA</p>
                <div className="client-detail-heading">
                  <h1>{company.company_name}</h1>
                  {company.is_active === false && (
                    <span className="client-status-badge">Desativado</span>
                  )}
                </div>
                <p className="subheading">{subtitle}</p>
              </div>
            </div>
            <Link className="primary-button" href={`/empresas/${id}/editar`}>
              Editar empresa
            </Link>
          </header>
          <div
            className="company-detail-tabs"
            role="tablist"
            aria-label="Seções da empresa"
          >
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
          <div
            id={`${tabsId}-panel-history`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-history`}
            tabIndex={0}
            hidden={activeTab !== "history"}
            className="detail-sections"
          >
            <EventTimeline
              clientId={id}
              title="Histórico de Contato"
              contacts={contacts.map((contact) => ({
                id: contact.id,
                full_name: contact.full_name,
              }))}
            />
          </div>
          <div
            id={`${tabsId}-panel-tasks`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-tasks`}
            tabIndex={0}
            hidden={activeTab !== "tasks"}
            className="detail-sections"
          >
            <section className="form-section">
              <div className="form-section-heading">
                <h2>Tarefas</h2>
                {company.is_active !== false && (
                  <button
                    type="button"
                    className="filter-button"
                    onClick={() => setTaskDialogOpen(true)}
                  >
                    Criar Tarefa
                  </button>
                )}
              </div>
              {tasks.failed ? (
                <p role="alert" className="form-error">
                  Não foi possível carregar as tarefas.{" "}
                  <button
                    type="button"
                    className="text-link"
                    onClick={tasks.reload}
                  >
                    Tentar novamente
                  </button>
                </p>
              ) : !tasks.rows ? (
                <p role="status">Carregando tarefas...</p>
              ) : tasks.rows.length === 0 ? (
                <p>Nenhuma tarefa vinculada.</p>
              ) : (
                <ul
                  className="lead-entries"
                  aria-label="Tarefas da empresa por criação, mais recentes primeiro"
                  tabIndex={0}
                >
                  {tasks.rows.map((task) => (
                    <li key={task.id}>
                      <strong>{task.subject}</strong>
                      <div>{task.display_status}</div>
                      <time dateTime={task.scheduled_at}>
                        {formatBrazilDateTime(task.scheduled_at)}
                      </time>
                      <div>
                        <Link
                          className="text-link"
                          href={`/tarefas/${task.id}/editar`}
                        >
                          Editar tarefa {task.subject}
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <div
            id={`${tabsId}-panel-company`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-company`}
            tabIndex={0}
            hidden={activeTab !== "company"}
            className="detail-sections"
          >
            <section className="form-section">
              <div className="form-section-heading">
                <div>
                  <h2>Dados da empresa</h2>
                  <p>Informações principais da empresa.</p>
                </div>
              </div>
              <div className="detail-grid">
                <DetailItem
                  label="Razão social / nome da empresa"
                  value={company.company_name}
                />
                <DetailItem label="Nome fantasia" value={company.trade_name} />
                <DetailItem
                  label="CNPJ"
                  value={formatCnpjForDisplay(company.tax_id)}
                />
                <DetailItem label="Segmento" value={company.industry} />
                <DetailItem label="Site" value={company.website} />
                <DetailItem
                  label="Telefone geral"
                  value={formatPhoneForDisplay(company.phone)}
                />
                <DetailItem label="E-mail geral" value={company.email} />
              </div>
            </section>
            <section className="form-section">
              <div className="form-section-heading">
                <div>
                  <h2>Endereço</h2>
                  <p>Localização da empresa.</p>
                </div>
              </div>
              <div className="detail-grid">
                <DetailItem
                  label="CEP"
                  value={formatCepForDisplay(company.postal_code)}
                />
                <DetailItem label="País" value={company.country} />
                <DetailItem label="Logradouro" value={company.street} />
                <DetailItem label="Número" value={company.street_number} />
                <DetailItem label="Complemento" value={company.complement} />
                <DetailItem label="Bairro" value={company.neighborhood} />
                <DetailItem label="Cidade" value={company.city} />
                <DetailItem label="Estado" value={company.state} />
              </div>
            </section>
            <section className="form-section">
              <div className="form-section-heading">
                <div>
                  <h2>Pessoas de contato</h2>
                  <p>Pessoas relacionadas a esta empresa.</p>
                </div>
                <Link className="filter-button" href={`/empresas/${id}/editar`}>
                  Editar contatos
                </Link>
              </div>
              {contacts.length === 0 ? (
                <p className="client-detail-empty">
                  Nenhum contato ativo cadastrado.
                </p>
              ) : (
                <div className="client-detail-contacts">
                  {contacts.map((contact) => (
                    <ContactCard contact={contact} key={contact.id} />
                  ))}
                </div>
              )}
            </section>
            <section className="form-section">
              <div className="form-section-heading">
                <div>
                  <h2>Descrição da empresa</h2>
                  <p>Apresentação da empresa e observações anteriores.</p>
                </div>
              </div>
              {company.description ? (
                <p className="client-detail-notes">{company.description}</p>
              ) : (
                <p className="client-detail-empty">
                  Nenhuma descrição registrada.
                </p>
              )}
              {company.notes && (
                <>
                  <h3>Observações anteriores</h3>
                  <p className="client-detail-notes">{company.notes}</p>
                </>
              )}
            </section>
          </div>
        </>
      ) : null}
      {taskDialogOpen && company && (
        <LeadTaskDialog
          company={company}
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
