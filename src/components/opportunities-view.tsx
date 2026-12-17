"use client";
import Link from "next/link";
import Breadcrumbs from "@/components/breadcrumbs";
import EmptyState from "@/components/empty-state";
import { RowActionLink } from "@/components/row-action";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { formatBrazilDate, getBrazilDateString } from "@/lib/brazil-date";
import { matchesSearch } from "@/lib/search-match";
import { toProjectHours } from "@/lib/project-time";
import OpportunityOptionField from "@/components/opportunity-option-field";

type Company = {
  id: string;
  company_name: string;
  is_active: boolean;
  contacts: { id: string; full_name: string }[];
};
type Opportunity = {
  id: string;
  company_id: string;
  contact_id: string;
  name: string;
  company_name: string;
  contact_name: string;
  status: string;
  loss_reason?: string | null;
  value: string | null;
  currency: string;
  opened_at: string;
  expected_close_at: string | null;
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
};
type OpportunityPage = {
  items: Opportunity[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};
const statuses = [
  "Em andamento",
  "Desenvolvimento",
  "Proposta",
  "Aceite da proposta",
  "Ganha",
  "Perdida",
];
const reasons = ["Preço", "Prazo", "Tecnologia", "Solução"];
const currencies = ["BRL", "USD", "EUR", "PES"];
function formatCurrencyInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 15);
  return (Number(digits || "0") / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function canonicalCurrency(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  return `${digits.slice(0, -2) || "0"}.${digits.slice(-2).padStart(2, "0")}`;
}
export default function OpportunitiesView({
  mode = "list",
  id,
}: {
  mode?: "list" | "form" | "edit";
  id?: string;
}) {
  const router = useRouter();
  const [companies, setCompanies] = useState<Company[]>([]),
    [items, setItems] = useState<Opportunity[]>([]),
    [savedOptions, setSavedOptions] = useState({ technology: [] as string[], service_type: [] as string[] }),
    [record, setRecord] = useState<Opportunity | null>(null),
    [loading, setLoading] = useState(mode === "list"),
    [recordLoading, setRecordLoading] = useState(mode === "edit"),
    [error, setError] = useState(""),
    [durationUnit, setDurationUnit] = useState<
      "hours" | "days" | "weeks" | "months"
    >("hours"),
    [clientId, setCompanyId] = useState(""),
    [contactId, setContactId] = useState(""),
    [status, setStatus] = useState(statuses[0]),
    [search, setSearch] = useState(""),
    [filterStatus, setFilterStatus] = useState(""),
    [openedAt, setOpenedAt] = useState(""),
    [view, setView] = useState<"grid" | "kanban">("grid"),
    [closeSort, setCloseSort] = useState<"asc" | "desc">("asc"),
    [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(25),
    [hasMore, setHasMore] = useState(false),
    [valueInput, setValueInput] = useState(""),
    [budgetInput, setBudgetInput] = useState(""),
    [currency, setCurrency] = useState("BRL"),
    [budgetCurrency, setBudgetCurrency] = useState("BRL");
  async function refresh(isCurrent: () => boolean = () => true) {
    const grid = mode === "list" && view === "grid";
    setLoading(true);
    try {
    const params = new URLSearchParams({
      paginated: "1",
      page: String(page),
      pageSize: String(pageSize),
      sort: closeSort,
    });
    if (search.trim()) params.set("q", search.trim());
    if (filterStatus) params.set("status", filterStatus);
    const response = await fetch(grid ? `/api/opportunities?${params}` : "/api/opportunities");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (isCurrent()) {
      if (grid && data.items.length === 0 && page > 1) setPage(page - 1);
      else {
        setItems(grid ? (data as OpportunityPage).items : data);
        if (grid) setHasMore((data as OpportunityPage).hasMore);
        setError("");
      }
    }
    } finally { if (isCurrent()) setLoading(false); }
  }
  useEffect(() => {
    setOpenedAt(getBrazilDateString());
    const requests: Promise<unknown>[] = [
       fetch("/api/companies?view=references")
         .then(async (r) => {
           const data = await r.json();
           if (!r.ok) throw new Error(data.error || "Não foi possível carregar as empresas.");
           return data as Company[];
         })
        .then(setCompanies),
    ];
    requests.push(fetch("/api/opportunities/options").then(async (response) => {
      if (!response.ok) throw new Error("Não foi possível carregar as opções.");
      const options = await response.json();
      setSavedOptions({
        technology: Array.isArray(options.technology) ? options.technology : [],
        service_type: Array.isArray(options.service_type) ? options.service_type : [],
      });
    }));
    Promise.all(requests).catch((e: Error) => setError(e.message));
  }, [mode]);

  const gridSearch = view === "grid" ? search : "";
  const gridStatus = view === "grid" ? filterStatus : "";
  const gridSort = view === "grid" ? closeSort : "asc";
  const gridPage = view === "grid" ? page : 1;
  const gridPageSize = view === "grid" ? pageSize : 25;
  useEffect(() => {
    let active = true;
    const load = () => {
      refresh(() => active).catch((reason: Error) => {
        if (active) setError(reason.message || "Não foi possível carregar as oportunidades.");
      });
    };
    if (mode === "list" && view === "grid" && search.trim()) {
      const timer = setTimeout(load, 200);
      return () => { active = false; clearTimeout(timer); };
    }
    load();
    return () => { active = false; };
  }, [mode, view, gridPage, gridPageSize, gridSearch, gridStatus, gridSort]);

  useEffect(() => {
    if (mode !== "edit" || !id) return;

    let active = true;
    setRecordLoading(true);
    setError("");

    fetch(`/api/opportunities/${id}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            data.error || "Não foi possível carregar a oportunidade.",
          );
        if (!active) return;
        setRecord(data);
        setCompanyId(data.company_id || "");
        setContactId(data.contact_id || "");
        setStatus(data.status || statuses[0]);
        setOpenedAt(String(data.opened_at || "").slice(0, 10));
        setValueInput(data.value == null ? "" : Number(data.value).toLocaleString("pt-BR", { minimumFractionDigits: 2 }));
        setBudgetInput(data.budget == null ? "" : Number(data.budget).toLocaleString("pt-BR", { minimumFractionDigits: 2 }));
        setCurrency(data.currency ?? "BRL");
        setBudgetCurrency(data.budget_currency ?? "BRL");
      })
      .catch((reason: Error) => {
        if (active) setError(reason.message);
      })
      .finally(() => {
        if (active) setRecordLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, id]);
  const company = companies.find((c) => c.id === clientId);
  const contactOptions = company?.contacts ?? [];
  const missingCompany = Boolean(
    record && !companies.some((c) => c.id === record.company_id && c.is_active !== false),
  );
  const missingContact = Boolean(
    record?.contact_id &&
      !contactOptions.some((c) => c.id === record.contact_id),
  );
  const filtered = mode === "list" && view === "grid" ? items : items.filter(
    (item) =>
      matchesSearch(
        `${item.name} ${item.company_name} ${item.contact_name}`,
        search,
      ) &&
      (!filterStatus || item.status === filterStatus),
  );
  const sorted = mode === "list" && view === "grid" ? filtered : [...filtered].sort((left, right) => {
    if (!left.expected_close_at) return right.expected_close_at ? 1 : 0;
    if (!right.expected_close_at) return -1;
    return closeSort === "asc"
      ? left.expected_close_at.localeCompare(right.expected_close_at)
      : right.expected_close_at.localeCompare(left.expected_close_at);
  });
  const technologies = Array.from(new Set([...savedOptions.technology, ...items.map((item) => item.technology).filter((value): value is string => Boolean(value))]));
  const services = Array.from(new Set([...savedOptions.service_type, ...items.map((item) => item.service_type).filter((value): value is string => Boolean(value))]));
  function addOption(type: "technology" | "service_type", value: string) {
    setSavedOptions((current) => ({ ...current, [type]: [...current[type], value] }));
  }
  async function changeStatus(item: Opportunity, next: string) {
    const loss_reason =
      next === "Perdida"
        ? window.prompt("Motivo da perda: Preço, Prazo, Tecnologia ou Solução")
        : "";
    if (
      next === "Perdida" &&
      (!loss_reason || !reasons.includes(loss_reason))
    ) {
      setError("Informe um motivo válido para a perda.");
      return;
    }
    const response = await fetch(`/api/opportunities/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next, loss_reason }),
    });
    if (!response.ok) {
      setError((await response.json()).error);
      return;
    }
    await refresh();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const data: Record<string, string> = Object.fromEntries(
      Array.from(form.entries()).map(([key, value]) => [key, String(value)]),
    );
    data.project_hours = String(
      toProjectHours(form.get("project_time") as string, durationUnit) ?? "",
    );
    delete data.project_time;
    data.value = canonicalCurrency(valueInput);
    data.budget = canonicalCurrency(budgetInput);
    data.currency = currency;
    data.budget_currency = data.budget ? budgetCurrency : "";
    data.recurring_revenue = form.has("recurring_revenue") ? "1" : "0";
    data.contact_id = contactId;
    if (!data.opened_at) data.opened_at = getBrazilDateString();
    if (data.status !== "Perdida") data.loss_reason = "";
    const editing = mode === "edit";
    if (editing) data.company_id = record?.company_id || clientId;
    try {
      const response = await fetch(
        editing ? `/api/opportunities/${id}` : "/api/opportunities",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...data, recurring_revenue: Number(data.recurring_revenue) }),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      router.push(editing ? `/oportunidades/${id}` : "/oportunidades");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <main className="records-page">
      <Breadcrumbs
        items={[
          { label: "Meu espaço", href: "/" },
          {
            label: "Oportunidades",
            href: mode === "list" ? undefined : "/oportunidades",
          },
          ...(mode === "edit" && id
            ? [
                {
                  label: "Detalhes da oportunidade",
                  href: `/oportunidades/${id}`,
                },
              ]
            : []),
          ...(mode === "form" ? [{ label: "Nova oportunidade" }] : []),
          ...(mode === "edit" ? [{ label: "Editar oportunidade" }] : []),
        ]}
      />
      <header className="records-header">
        <div>
          <p className="eyebrow">VENDAS</p>
          <h1>
            {mode === "form"
              ? "Nova oportunidade"
              : mode === "edit"
                ? "Editar oportunidade"
                : "Oportunidades"}
          </h1>
          <p className="subheading">
            {mode === "edit"
              ? "Atualize os dados do negócio."
              : "Acompanhe propostas e negócios vinculados às empresas."}
          </p>
        </div>
        {mode === "form" || mode === "edit" ? (
          <Link
            href={
              mode === "edit" && id ? `/oportunidades/${id}` : "/oportunidades"
            }
            className="text-link"
          >
            {mode === "edit" ? "← Voltar aos detalhes" : "← Voltar às oportunidades"}
          </Link>
        ) : (
          <Link href="/oportunidades/nova" className="primary-button">
            ＋ Nova oportunidade
          </Link>
        )}
      </header>
      {mode === "edit" && recordLoading && (
        <p role="status">Carregando oportunidade...</p>
      )}
      {mode === "edit" && !recordLoading && error && !record && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {(mode === "form" || (mode === "edit" && record)) && (
        <section className="form-section">
          <div className="form-section-heading">
            <div>
              <h2>Dados da oportunidade</h2>
              <p>
                {mode === "edit"
                  ? "Atualize os dados do negócio."
                  : "Preencha os dados do novo negócio."}
              </p>
            </div>
          </div>
          <form className="client-form" onSubmit={submit}>
            <div className="form-grid">
              <label className="form-field">
                Nome *
                <input
                  name="name"
                  required
                  defaultValue={record?.name ?? ""}
                />
              </label>
              <label className="form-field">
                Empresa *
                <select
                  name="company_id"
                  required
                  value={clientId}
                  disabled={mode === "edit"}
                  onChange={(e) => {
                    setCompanyId(e.target.value);
                    setContactId("");
                  }}
                >
                  <option value="">Selecione</option>
                  {missingCompany && record && (
                    <option value={record.company_id}>
                      {record.company_name} (inativo)
                    </option>
                  )}
                  {companies
                    .filter((c) => c.is_active !== false)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_name}
                      </option>
                    ))}
                </select>
                {mode === "edit" && (
                  <small>A empresa não pode ser alterada.</small>
                )}
              </label>
              <label className="form-field">
                Contato *
                <select
                  name="contact_id"
                  required
                  disabled={!clientId}
                  value={contactId}
                  onChange={(e) => setContactId(e.target.value)}
                >
                  <option value="">Selecione</option>
                  {missingContact && record && (
                    <option value={record.contact_id}>
                      {record.contact_name} (inativo)
                    </option>
                  )}
                  {contactOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <OpportunityOptionField label="Tecnologia" name="technology" initialValue={record?.technology ?? ""} options={technologies} onCreated={(value) => addOption("technology", value)} />
              <label className="form-field">
                Valor ({currency})
                <input
                  inputMode="numeric"
                  value={valueInput}
                  onChange={(event) => setValueInput(formatCurrencyInput(event.target.value))}
                />
              </label>
              <label className="form-field">
                Moeda do valor
                <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
                  {currencies.map((option) => <option key={option}>{option}</option>)}
                </select>
              </label>
              <OpportunityOptionField label="Tipo do serviço" name="service_type" initialValue={record?.service_type ?? ""} options={services} onCreated={(value) => addOption("service_type", value)} />
              <label className="checkbox-field opportunity-recurring-field">
                <input type="checkbox" name="recurring_revenue" defaultChecked={record?.recurring_revenue === 1} />
                Receita recorrente
              </label>
              <label className="form-field">
                Recursos
                <textarea
                  name="resources"
                  defaultValue={record?.resources ?? ""}
                />
              </label>
              <label className="form-field">
                Orçamento da empresa ({budgetCurrency})
                <input
                  inputMode="numeric"
                  value={budgetInput}
                  onChange={(event) => setBudgetInput(formatCurrencyInput(event.target.value))}
                />
              </label>
              <label className="form-field">
                Moeda do budget
                <select value={budgetCurrency} onChange={(event) => setBudgetCurrency(event.target.value)}>
                  {currencies.map((option) => <option key={option}>{option}</option>)}
                </select>
              </label>
              <label className="form-field">
                Tempo de projeto
                <input
                  name="project_time"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={record?.project_hours ?? ""}
                />
              </label>
              <label className="form-field">
                Unidade
                <select
                  value={durationUnit}
                  onChange={(e) =>
                    setDurationUnit(
                      e.target.value as "hours" | "days" | "weeks" | "months",
                    )
                  }
                >
                  <option value="hours">Horas</option>
                  <option value="days">Dias</option>
                  <option value="weeks">Semanas</option>
                  <option value="months">Meses</option>
                </select>
              </label>
              <label className="form-field">
                Data de abertura
                <input
                  name="opened_at"
                  type="date"
                  value={openedAt}
                  onChange={(e) => setOpenedAt(e.target.value)}
                />
              </label>
              <label className="form-field">
                Previsão de fechamento
                <input
                  name="expected_close_at"
                  type="date"
                  defaultValue={record?.expected_close_at ?? ""}
                />
              </label>
              <label className="form-field">
                Status
                <select
                  name="status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {status === "Perdida" && (
                <label className="form-field">
                  Motivo da perda *
                  <select
                  name="loss_reason"
                  required
                  defaultValue={record?.loss_reason ?? ""}
                >
                    <option value="">Selecione</option>
                    {reasons.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="form-field">
                Necessidade da empresa
                <textarea
                  name="customer_need"
                  defaultValue={record?.customer_need ?? ""}
                />
              </label>
              <label className="form-field">
                Solução ofertada
                <textarea
                  name="offered_solution"
                  defaultValue={record?.offered_solution ?? ""}
                />
              </label>
              <label className="form-field">
                Observações
                <textarea
                  name="notes"
                  defaultValue={record?.notes ?? ""}
                />
              </label>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary-button" type="submit">
              {mode === "edit"
                ? "Salvar oportunidade"
                : "Cadastrar oportunidade"}
            </button>
          </form>
        </section>
      )}
      {mode === "list" && (
        <>
           <div className={`contact-filters opportunity-filters${view === "grid" ? " opportunity-filters--paged" : ""}`}>
            <input
              aria-label="Buscar oportunidades"
              placeholder="Buscar por oportunidade, empresa ou contato..."
              value={search}
               onChange={(e) => { setPage(1); setSearch(e.target.value); }}
            />
            <label>
              <span>Status</span>
              <select
                aria-label="Filtrar por status"
                value={filterStatus}
                 onChange={(e) => { setPage(1); setFilterStatus(e.target.value); }}
              >
                <option value="">Todos</option>
                {statuses.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <span className="contact-count">
               {filtered.length} oportunidade(s) {view === "grid" ? "nesta página" : ""}
            </span>
            {view === "grid" && (
              <label>
                <span>Por página</span>
                <select aria-label="Oportunidades por página" value={pageSize} onChange={(event) => { setPage(1); setPageSize(Number(event.target.value)); }}>
                  {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
            )}
            <div className="opportunity-view-switch lead-view-toggle" role="group" aria-label="Visualização das oportunidades">
               <button type="button" className="filter-button" aria-pressed={view === "grid"} onClick={() => { setPage(1); setView("grid"); }}>Grid</button>
               <button type="button" className="filter-button" aria-pressed={view === "kanban"} onClick={() => { setPage(1); setView("kanban"); }}>Kanban</button>
            </div>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {loading ? <p role="status">Carregando oportunidades...</p> : !filtered.length && !error ? (
            <EmptyState
              icon="◈"
              title="Nenhuma oportunidade encontrada"
              description="Experimente ajustar a busca ou os filtros."
              action={
                <Link className="primary-button" href="/oportunidades/nova">
                  ＋ Cadastrar oportunidade
                </Link>
              }
            />
          ) : view === "kanban" ? (
            <div className="opportunity-kanban lead-kanban" role="region" aria-label="Kanban de oportunidades" tabIndex={0}>
              {statuses.map((stage) => (
                <section key={stage} className="opportunity-kanban-column lead-kanban-column" aria-label={stage}>
                  <h2>{stage} ({filtered.filter((item) => item.status === stage).length})</h2>
                  {!filtered.some((item) => item.status === stage) && <p>Nenhuma oportunidade neste status.</p>}
                  {sorted.filter((item) => item.status === stage).map((item) => (
                    <Link className="opportunity-kanban-card lead-kanban-card" key={item.id} href={`/oportunidades/${item.id}`}>
                      <b>{item.name}</b>
                      <span>{item.company_name} · {item.contact_name}</span>
                      <span>Previsão: {formatBrazilDate(item.expected_close_at)}</span>
                      {item.value && <span>{item.currency} {Number(item.value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>}
                    </Link>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <div
              className="opportunity-table"
              role="table"
              aria-label="Lista de oportunidades"
            >
              <div className="opportunity-table-header" role="row">
                <span role="columnheader">Oportunidade</span>
                <span role="columnheader">Tipo do serviço</span>
                <span role="columnheader">Tecnologia</span>
                <span role="columnheader">Empresa</span>
                <span role="columnheader">Contato</span>
                <span role="columnheader">Valor</span>
                <span role="columnheader">Abertura</span>
                <span role="columnheader">
                  <button type="button" className="opportunity-sort" onClick={() => setCloseSort((sort) => sort === "asc" ? "desc" : "asc")}>
                    Previsão de fechamento {closeSort === "asc" ? "↑" : "↓"}
                  </button>
                </span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Ações</span>
              </div>
              {sorted.map((o) => (
                <article
                  className="opportunity-table-row"
                  role="row"
                  key={o.id}
                >
                  <span
                    className="opportunity-name"
                    role="cell"
                    data-label="Oportunidade"
                  >
                    <span className="contact-list-avatar">
                      {o.name.trim().slice(0, 2).toUpperCase()}
                    </span>
                    <b>{o.name}</b>
                    <Link
                      className="opportunity-row-link"
                      href={`/oportunidades/${o.id}`}
                      aria-label={`Ver detalhes de ${o.name}`}
                    />
                  </span>
                  <span role="cell" data-label="Tipo do serviço">
                    {o.service_type || "—"}
                  </span>
                  <span role="cell" data-label="Tecnologia">
                    {o.technology || "—"}
                  </span>
                  <span role="cell" data-label="Empresa">
                    {o.company_name}
                  </span>
                  <span role="cell" data-label="Contato">
                    {o.contact_name}
                  </span>
                  <span role="cell" data-label="Valor">
                    {o.value == null
                      ? "—"
                      : `${o.currency} ${Number(o.value).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`}
                  </span>
                  <span role="cell" data-label="Abertura">
                    {formatBrazilDate(o.opened_at)}
                  </span>
                  <span role="cell" data-label="Previsão de fechamento">
                    {formatBrazilDate(o.expected_close_at)}
                  </span>
                  <label className="opportunity-status" role="cell" data-label="Status">
                    <select aria-label={`Status de ${o.name}`} value={o.status} onChange={(e) => changeStatus(o, e.target.value)}>
                      {statuses.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </label>
                  <span
                    className="opportunity-row-actions"
                    role="cell"
                    data-label="Ações"
                  >
                    <RowActionLink
                      href={`/oportunidades/${o.id}/editar`}
                      icon="✎"
                      label={`Editar oportunidade ${o.name}`}
                    />
                  </span>
                </article>
              ))}
            </div>
          )}
          {view === "grid" && !loading && !error && (
            <nav className="opportunity-pagination" aria-label="Páginas de oportunidades">
              <button type="button" className="filter-button" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
              <span>Página {page}</span>
              <button type="button" className="filter-button" disabled={!hasMore} onClick={() => setPage(page + 1)}>Próxima</button>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
