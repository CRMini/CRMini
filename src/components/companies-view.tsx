"use client";

import Link from "next/link";
import Breadcrumbs from "@/components/breadcrumbs";
import Image from "next/image";
import EmptyState from "@/components/empty-state";
import { RowActionButton, RowActionLink } from "@/components/row-action";
import { useEffect, useState } from "react";
import { formatBrazilDate } from "@/lib/brazil-date";

type Company = {
  id: string;
  company_name: string;
  trade_name?: string;
  industry?: string;
  phone?: string;
  email?: string;
  city?: string;
  logo_path?: string;
  last_contact_at?: string | null;
  is_active?: boolean;
  contacts: { full_name: string; email?: string; is_primary: boolean }[];
};

export default function CompaniesView() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("true");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const load = () => {
      setLoading(true);
      const params = new URLSearchParams({ active: activeFilter });
      if (query) params.set("q", query);
      fetch(`/api/companies?${params}`)
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error);
          if (active) { setCompanies(data); setError(""); }
        })
        .catch((reason: Error) => { if (active) setError(reason.message); })
        .finally(() => { if (active) setLoading(false); });
    };
    if (!query) load();
    else { const timer = setTimeout(load, 200); return () => { active = false; clearTimeout(timer); }; }
    return () => { active = false; };
  }, [query, activeFilter]);

  async function deactivate(id: string) {
    if (!window.confirm("Remover esta empresa sem vínculos? Se houver contatos ou histórico, ela será desativada e os dados serão preservados."))
      return;
    try {
      const response = await fetch(`/api/companies/${id}`, { method: "DELETE" });
      if (!response.ok)
        throw new Error("Não foi possível remover ou desativar a empresa.");
      const params = new URLSearchParams({ active: activeFilter });
      if (query) params.set("q", query);
      const refreshed = await fetch(`/api/companies?${params}`);
      if (!refreshed.ok) throw new Error("Não foi possível atualizar a lista de empresas.");
      setCompanies(await refreshed.json());
      setError("");
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  return (
    <main className="records-page">
      <Breadcrumbs
        items={[{ label: "Meu espaço", href: "/" }, { label: "Empresas" }]}
      />
      <header className="records-header">
        <div>
          <p className="eyebrow">RELACIONAMENTO</p>
          <h1>Empresas</h1>
          <p className="subheading">
            Empresas e pessoas de contato em um só lugar.
          </p>
        </div>
        <Link className="primary-button" href="/empresas/novo">
          ＋ Nova empresa
        </Link>
      </header>
      <div className="contact-filters company-filters">
        <input
          aria-label="Buscar empresas"
          placeholder="Buscar empresa ou contato..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <label>
          <span>Situação</span>
          <select aria-label="Filtrar por situação" value={activeFilter} onChange={(event) => setActiveFilter(event.target.value)}>
            <option value="true">Ativas</option>
            <option value="false">Inativas</option>
            <option value="all">Todas</option>
          </select>
        </label>
        <span className="contact-count">
          {companies.length} {companies.length === 1 ? "empresa" : "empresas"}
        </span>
      </div>
      {error && <p className="form-error">{error}</p>}
      {loading ? <p role="status">Carregando empresas...</p> : error ? null : companies.length === 0 ? (
        <EmptyState
          icon="◎"
          title="Nenhuma empresa cadastrada"
          description="Comece adicionando uma empresa e seus contatos."
          action={
            <Link className="primary-button" href="/empresas/novo">
              Cadastrar primeira empresa
            </Link>
          }
        />
      ) : (
        <div className="client-list company-grid" role="table" aria-label="Empresas">
          <div className="company-grid-header company-grid-track" role="row">
            <span aria-hidden="true" />
            {["Empresa", "Contato", "Telefone", "Segmento", "Proprietário", "Último contato", "Ações"].map((label) => (
              <span role="columnheader" key={label}>{label}</span>
            ))}
          </div>
          {companies.map((company) => {
            const main =
              company.contacts?.find((contact) => contact.is_primary) ||
              company.contacts?.[0];
            return (
              <article className="client-row company-grid-row company-grid-track" role="row" key={company.id}>
                <div className="company-logo" role="cell" aria-label={`Logo de ${company.company_name}`}>
                  {company.logo_path ? (
                    <Image
                      src={company.logo_path}
                      alt=""
                      width={56}
                      height={56}
                      unoptimized
                    />
                  ) : (
                    company.company_name.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="company-info company-grid-cell" role="cell" data-label="Empresa">
                  <b>
                    {company.company_name} {!company.is_active && "(Desativada)"}
                  </b>
                  <small>Nome fantasia: {company.trade_name || "—"}</small>
                </div>
                <div className="company-contact company-grid-cell" role="cell" data-label="Contato">
                  <b>{main?.full_name || "Sem contato"}</b>
                  <small>
                    {main?.email || company.email || "Nenhum e-mail"}
                  </small>
                </div>
                <span className="company-grid-cell" role="cell" data-label="Telefone">{company.phone || "—"}</span>
                <span className="company-grid-cell" role="cell" data-label="Segmento">{company.industry || "—"}</span>
                <span className="company-grid-cell" role="cell" data-label="Proprietário">Não disponível</span>
                <span className="company-grid-cell" role="cell" data-label="Último contato">
                  {company.last_contact_at ? formatBrazilDate(company.last_contact_at) : "Não registrado"}
                </span>
                <Link
                  className="client-row-link"
                  href={`/empresas/${company.id}`}
                  aria-label={`Ver detalhes de ${company.company_name}`}
                />
                <span className="client-row-actions" role="cell" aria-label="Ações">
                  <RowActionLink
                    href={`/empresas/${company.id}/editar`}
                    icon="✎"
                    label={`Editar empresa ${company.company_name}`}
                  />
                  {company.is_active && (
                    <RowActionButton
                      icon="⊘"
                      tone="danger"
                      label={`Remover ou desativar empresa ${company.company_name}`}
                      onClick={() => void deactivate(company.id)}
                    />
                  )}
                </span>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
