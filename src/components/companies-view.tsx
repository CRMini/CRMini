"use client";

import Link from "next/link";
import Breadcrumbs from "@/components/breadcrumbs";
import Image from "next/image";
import EmptyState from "@/components/empty-state";
import { RowActionButton, RowActionLink } from "@/components/row-action";
import { useEffect, useState } from "react";

type Company = {
  id: string;
  company_name: string;
  trade_name?: string;
  industry?: string;
  phone?: string;
  email?: string;
  city?: string;
  logo_path?: string;
  is_active?: boolean;
  contacts: { full_name: string; email?: string; is_primary: boolean }[];
};

export default function CompaniesView() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const load = () => {
      setLoading(true);
      fetch(`/api/companies${query ? `?q=${encodeURIComponent(query)}` : ""}`)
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
  }, [query]);

  async function deactivate(id: string) {
    if (!window.confirm("Desativar esta empresa? O histórico será preservado."))
      return;
    try {
      const response = await fetch(`/api/companies/${id}`, { method: "DELETE" });
      if (!response.ok)
        throw new Error("Não foi possível desativar a empresa.");
      setCompanies((current) =>
        current.map((company) =>
          company.id === id ? { ...company, is_active: false } : company,
        ),
      );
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
      <div className="records-toolbar">
        <input
          aria-label="Buscar empresas"
          placeholder="Buscar empresa ou contato..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span>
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
        <div className="client-list">
          {companies.map((company) => {
            const main =
              company.contacts?.find((contact) => contact.is_primary) ||
              company.contacts?.[0];
            return (
              <article className="client-row" key={company.id}>
                <div className="company-logo">
                  {company.logo_path ? (
                    <Image
                      src={company.logo_path}
                      alt={`Logo ${company.company_name}`}
                      width={56}
                      height={56}
                      unoptimized
                    />
                  ) : (
                    company.company_name.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="company-info">
                  <b>
                    {company.company_name} {!company.is_active && "(Desativada)"}
                  </b>
                  <small>Nome fantasia: {company.trade_name || "—"}</small>
                </div>
                <div className="company-meta">
                  <span>
                    <b>Telefone</b>
                    {company.phone || "—"}
                  </span>
                  <span>
                    <b>Segmento</b>
                    {company.industry || "—"}
                  </span>
                </div>
                <div className="company-contact">
                  <b>{main?.full_name || "Sem contato"}</b>
                  <small>
                    {main?.email || company.email || "Nenhum e-mail"}
                  </small>
                </div>
                <Link
                  className="client-row-link"
                  href={`/empresas/${company.id}`}
                  aria-label={`Ver detalhes de ${company.company_name}`}
                />
                <span className="client-row-actions">
                  <RowActionLink
                    href={`/empresas/${company.id}/editar`}
                    icon="✎"
                    label={`Editar empresa ${company.company_name}`}
                  />
                  {company.is_active && (
                    <RowActionButton
                      icon="⊘"
                      tone="danger"
                      label={`Desativar empresa ${company.company_name}`}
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
