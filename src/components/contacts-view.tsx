"use client";

import Link from "next/link";
import Breadcrumbs from "@/components/breadcrumbs";
import Image from "next/image";
import EmptyState from "@/components/empty-state";
import { RowActionButton, RowActionLink } from "@/components/row-action";
import { useEffect, useState } from "react";
import { formatBrazilDate } from "@/lib/brazil-date";
import { CLIENT_SEGMENTS } from "@/lib/segments";

type Contact = {
  id: string;
  full_name: string;
  job_title?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  birthday?: string;
  updated_at?: string | null;
  linkedin_url?: string;
  is_primary: boolean;
  is_active: boolean;
  company_id: string;
  lead_id?: string;
  company_name: string;
  trade_name?: string;
  industry?: string;
  logo_path?: string;
};

export default function ContactsView() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState("");
  const [segment, setSegment] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (segment) params.set("segment", segment);
      if (includeInactive) params.set("include_inactive", "1");
      params.set("paginated", "1");
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      fetch(`/api/contacts${params.size ? `?${params}` : ""}`)
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error || "Falha ao carregar contatos.");
          if (active) {
            if (data.items.length === 0 && page > 1) {
              setPage(page - 1);
            } else {
              setContacts(data.items);
              setHasMore(data.hasMore);
              setError("");
              setActionError("");
            }
          }
        })
        .catch((reason: Error) => { if (active) setError(reason.message); })
        .finally(() => { if (active) setLoading(false); });
    };
    if (!query && !segment) load();
    else { const timer = setTimeout(load, 200); return () => { active = false; clearTimeout(timer); }; }
    return () => { active = false; };
  }, [query, segment, includeInactive, page, pageSize, revision]);

  async function changeActive(contact: Contact) {
    if (contact.is_active && !window.confirm("Desativar este contato? O histórico será preservado.")) return;
    try {
      const response = await fetch(`/api/contacts/${contact.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ is_active: !contact.is_active }) });
      let updated: { is_active: boolean; updated_at?: string | null } | undefined;
      try { updated = await response.json(); } catch { updated = undefined; }
      if (!response.ok) { setActionError(updated && "error" in updated ? String((updated as { error: string }).error) : "Não foi possível atualizar o contato."); return; }
      if (!updated) throw new Error("Não foi possível atualizar o contato.");
      setActionError("");
      setContacts((current) => includeInactive ? current.map((item) => item.id === contact.id ? {
        ...item,
        is_active: updated!.is_active,
        updated_at: updated!.updated_at === undefined ? item.updated_at : updated!.updated_at,
      } : item) : current.filter((item) => item.id !== contact.id));
      if (!includeInactive) setRevision((current) => current + 1);
    } catch {
      setActionError("Não foi possível atualizar o contato.");
    }
  }

  return (
    <main className="records-page">
      <Breadcrumbs
        items={[{ label: "Meu espaço", href: "/" }, { label: "Contatos" }]}
      />
      <header className="records-header">
        <div>
          <p className="eyebrow">RELACIONAMENTO</p>
          <h1>Contatos</h1>
          <p className="subheading">
            Pessoas e informações de contato dos seus empresas.
          </p>
        </div>
        <div className="records-header-actions">
          <Link className="filter-button" href="/contatos/importar">
            Importar do LinkedIn
          </Link>
          <Link className="primary-button" href="/contatos/novo">
            ＋ Novo contato
          </Link>
        </div>
      </header>
      <div className="contact-filters">
        <input
          aria-label="Buscar contatos"
          placeholder="Buscar por nome, empresa, e-mail ou telefone..."
          value={query}
          onChange={(event) => { setPage(1); setQuery(event.target.value); }}
        />
        <label>
          <span>Segmento</span>
          <select
            aria-label="Filtrar por segmento"
            value={segment}
            onChange={(event) => { setPage(1); setSegment(event.target.value); }}
          >
            <option value="">Todos</option>
            {CLIENT_SEGMENTS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <div className="contact-filter-meta">
          <span className="contact-count">{contacts.length} contato(s) nesta página</span>
          <label className="contact-filter-toggle"><input type="checkbox" checked={includeInactive} onChange={(event) => { setPage(1); setIncludeInactive(event.target.checked); }} /><span>Contatos inativos</span></label>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      {loading ? <p role="status">Carregando contatos...</p> : error ? null : !contacts.length ? (
        <EmptyState
          icon="♙"
          title="Nenhum contato encontrado"
          description="Experimente ajustar a busca ou o filtro de segmento."
          action={
            <Link className="text-link" href="/empresas">
              Ver empresas →
            </Link>
          }
        />
      ) : (
        <div className="contact-list" role="table" aria-label="Lista de contatos">
          <div className="contact-list-header" role="row">
            <span role="columnheader">Contato</span>
            <span role="columnheader">Empresa/Lead</span>
            <span role="columnheader">E-mail</span>
            <span role="columnheader">Telefone</span>
            <span role="columnheader">Cargo</span>
            <span role="columnheader">Última Atualização</span>
            <span role="columnheader">Proprietário</span>
            <span role="columnheader">Ações</span>
          </div>
          {contacts.map((contact) => (
            <article className="contact-row contact-row--contacts" role="row" key={contact.id}>
              <div className="contact-list-person" role="cell">
                <div className="contact-list-avatar" aria-hidden="true">
                  {contact.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                </div>
                <div className="contact-person-info">
                  <div className="contact-name-line">
                    <b>{contact.full_name}{!contact.is_active && " (Desativado)"}</b>
                    {contact.is_primary && <span className="primary-badge">Principal</span>}
                  </div>
                  {contact.linkedin_url && (
                    <a className="linkedin-link" href={contact.linkedin_url} target="_blank" rel="noreferrer" aria-label={`LinkedIn de ${contact.full_name}`}>in</a>
                  )}
                </div>
              </div>
              <div className="contact-list-company" role="cell">
                {contact.logo_path ? (
                  <Image
                    src={contact.logo_path}
                    alt=""
                    width={30}
                    height={30}
                    unoptimized
                  />
                ) : (
                  <span className="company-mini-mark">
                    {contact.company_name.slice(0, 1)}
                  </span>
                )}
                <span>
                  <Link href={contact.lead_id ? `/leads/${contact.lead_id}` : `/empresas/${contact.company_id}`}>
                    {contact.trade_name || contact.company_name}
                  </Link>
                  <small>{contact.lead_id ? "Lead" : contact.industry || "Segmento não informado"}</small>
                </span>
              </div>
              <span className="contact-grid-value" role="cell" data-label="E-mail">
                {contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : "—"}
              </span>
              <span className="contact-grid-value" role="cell" data-label="Telefone">{contact.mobile || contact.phone || "—"}</span>
              <span className="contact-grid-value" role="cell" data-label="Cargo">{contact.job_title || "—"}</span>
              <span className="contact-grid-value" role="cell" data-label="Última Atualização">{formatBrazilDate(contact.updated_at)}</span>
              <span className="contact-grid-owner" role="cell" data-label="Proprietário">
                <span>Não disponível</span>
              </span>
              <span className="contact-grid-actions" role="cell" data-label="Ações">
                <span className="contact-row-actions">
                <RowActionLink
                  href={`/contatos/${contact.id}`}
                  icon="✎"
                  label={`Editar contato ${contact.full_name}`}
                />
                <RowActionButton
                  icon={contact.is_active ? "⊘" : "↻"}
                  tone={contact.is_active ? "danger" : "default"}
                  label={`${contact.is_active ? "Desativar" : "Reativar"} contato ${contact.full_name}`}
                  onClick={() => void changeActive(contact)}
                />
                </span>
              </span>
            </article>
          ))}
        </div>
      )}
      {!loading && !error && (
        <nav className="opportunity-pagination" aria-label="Páginas de contatos">
          <label className="pagination-size">
            <span>Contatos por página</span>
            <select aria-label="Contatos por página" value={pageSize} onChange={(event) => { setPage(1); setPageSize(Number(event.target.value)); }}>
              {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          <button type="button" className="filter-button" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <span>Página {page}</span>
          <button type="button" className="filter-button" disabled={!hasMore || contacts.length === 0} onClick={() => setPage(page + 1)}>Próxima</button>
        </nav>
      )}
    </main>
  );
}
