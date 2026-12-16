"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import Breadcrumbs from "@/components/breadcrumbs";
import { formatPhone, formatPhoneForDisplay } from "@/lib/phone";

type Company = { id: string; company_name: string; is_active?: boolean };
type Lead = { id: string; company_name: string; is_active?: boolean; status?: string };

export default function ContactForm({
  id,
  returnTo,
}: {
  id?: string;
  returnTo?: string;
}) {
  const safeReturnTo =
    returnTo === "/contatos/importar" ? returnTo : "/contatos";
  const backLabel =
    safeReturnTo === "/contatos/importar"
      ? "← Voltar à importação"
      : "← Voltar aos contatos";
  const [companies, setCompanies] = useState<Company[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [association, setAssociation] = useState<"company" | "lead">("company");
  const [addressMode, setAddressMode] = useState<"own" | "headquarters">("own");
  const [ownAddress, setOwnAddress] = useState<Record<string, string>>({});
  const [ownerName, setOwnerName] = useState("");
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [contact, setContact] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const loadCompanies = fetch("/api/companies?compact=1").then(async (response) => {
      if (!response.ok) throw new Error("Não foi possível carregar as empresas.");
      return response.json() as Promise<Company[]>;
    });
    fetch("/api/leads").then(async (response) => {
      if (!response.ok) return [];
      const data: unknown = await response.json();
      return Array.isArray(data) ? data as Lead[] : [];
    }).then(setLeads).catch(() => {});
    if (!id) fetch("/api/settings").then((response) => response.json()).then((data: { userName?: string }) => {
      setOwnerName(data.userName || "");
    }).catch(() => {});
    const loadContact = id
      ? (async () => {
          let response: Response;
          try {
            response = await fetch(`/api/contacts/${id}`);
          } catch {
            throw new Error("Não foi possível carregar o contato.");
          }
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Não foi possível carregar o contato.");
          return result;
        })()
      : Promise.resolve(null);
    Promise.allSettled([loadCompanies, loadContact]).then(([clientsResult, contactResult]) => {
      if (clientsResult.status === "fulfilled") setCompanies(clientsResult.value);
      else setError("Não foi possível carregar as empresas.");
      if (contactResult.status === "fulfilled" && contactResult.value) {
        setContact(contactResult.value);
        setAssociation(contactResult.value.lead_id ? "lead" : "company");
        setAddressMode(contactResult.value.address_mode || "own");
        setOwnAddress(Object.fromEntries(
          ["street", "street_number", "complement", "neighborhood", "city", "state", "postal_code", "country"]
            .map((field) => [field, contactResult.value[`own_${field}`] ?? (contactResult.value.address_mode === "headquarters" ? "" : contactResult.value[field] ?? "")]),
        ));
        setOwnerName(contactResult.value.owner_name || "");
        setCompanies((current) => current.some((company) => company.id === contactResult.value.company_id)
          ? current
          : [...current, { id: contactResult.value.company_id, company_name: contactResult.value.company_name }]);
      } else if (contactResult.status === "rejected") {
        setError(contactResult.reason instanceof Error ? contactResult.reason.message : "Não foi possível carregar o contato.");
      }
    }).finally(() => setLoading(false));
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setFieldError(null);
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (id) delete data.company_id;
    if (!id && association === "lead") delete data.company_id;
    if (!id && association === "company") delete data.lead_id;
    const body = { ...data, do_not_send: data.do_not_send !== "false" };
    try {
      const response = await fetch(id ? `/api/contacts/${id}` : "/api/contacts", {
        method: id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (id ? "Não foi possível atualizar o contato." : "Não foi possível cadastrar o contato."));
      window.location.assign(safeReturnTo);
    } catch (reason) {
      const message = (reason as Error).message;
      const field = /nome/i.test(message) ? "full_name" : /empresa|lead|vínculo/i.test(message) ? association === "lead" ? "lead_id" : "company_id" :
        /endereço|modo/i.test(message) ? "address_mode" : /proprietário/i.test(message) ? "owner_name" :
        /envio/i.test(message) ? "do_not_send" : /aniversário/i.test(message) ? "birthday" : null;
      if (field) setFieldError({ field, message });
      else setError(message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <main className="records-page"><p role="status">Carregando contato...</p></main>;
  const edit = Boolean(id);
  if (id && error && !contact) return <main className="records-page">
    <Breadcrumbs items={[{ label: "Meu espaço", href: "/" }, { label: "Contatos", href: "/contatos" }, { label: "Editar contato" }]} />
    <header className="records-header"><div><p className="eyebrow">RELACIONAMENTO</p><h1>Editar contato</h1><p className="subheading">Atualize os dados do contato.</p></div><Link className="text-link" href={safeReturnTo}>{backLabel}</Link></header>
    <p className="form-error" role="alert">{error || "Não foi possível carregar o contato."}</p>
  </main>;
  return <main className="records-page">
    <Breadcrumbs items={[{ label: "Meu espaço", href: "/" }, { label: "Contatos", href: "/contatos" }, { label: edit ? "Editar contato" : "Novo contato" }]} />
    <header className="records-header"><div><p className="eyebrow">RELACIONAMENTO</p><h1>{edit ? "Editar contato" : "Novo contato"}</h1><p className="subheading">{edit ? "Atualize os dados do contato." : "Cadastre uma pessoa vinculada a uma empresa."}</p></div><Link className="text-link" href={safeReturnTo}>{backLabel}</Link></header>
    <section className="form-section"><h2>Dados do contato</h2>
      <form key={contact?.id || "new"} className="client-form" onSubmit={submit}><div className="form-grid">
        <label className={`form-field${fieldError?.field === "full_name" ? " has-error" : ""}`}>Nome completo *<input name="full_name" required maxLength={200} defaultValue={contact?.full_name || ""} aria-invalid={fieldError?.field === "full_name"} aria-describedby={fieldError?.field === "full_name" ? "contact-full-name-error" : undefined} />{fieldError?.field === "full_name" && <span id="contact-full-name-error" className="form-field-error" role="alert">{fieldError.message}</span>}</label>
        {!edit && <label className="form-field">Vincular a<select value={association} onChange={(event) => { const next = event.target.value as "company" | "lead"; setAssociation(next); setAddressMode(next === "lead" ? "headquarters" : "own"); }}><option value="company">Empresa</option><option value="lead">Lead</option></select></label>}
        {association === "company" ? <label className={`form-field${fieldError?.field === "company_id" ? " has-error" : ""}`}>Empresa *<select name="company_id" required={!edit} defaultValue={contact?.company_id || ""} disabled={edit} aria-invalid={fieldError?.field === "company_id"} aria-describedby={fieldError?.field === "company_id" ? "contact-association-error" : undefined}><option value="" disabled>Selecione</option>{companies.filter((c) => c.is_active !== false || c.id === contact?.company_id).map((company) => <option key={company.id} value={company.id}>{company.company_name}</option>)}</select>{edit && <small>A empresa não pode ser alterada.</small>}{fieldError?.field === "company_id" && <span id="contact-association-error" className="form-field-error" role="alert">{fieldError.message}</span>}</label> :
          <label className={`form-field${fieldError?.field === "lead_id" ? " has-error" : ""}`}>Lead *<select name="lead_id" required={!edit} defaultValue={contact?.lead_id || ""} disabled={edit} aria-invalid={fieldError?.field === "lead_id"} aria-describedby={fieldError?.field === "lead_id" ? "contact-association-error" : undefined}><option value="" disabled>Selecione</option>{leads.filter((l) => (l.is_active !== false && l.status !== "Qualificado") || l.id === contact?.lead_id).map((lead) => <option key={lead.id} value={lead.id}>{lead.company_name}</option>)}</select>{edit ? <small>O vínculo com o Lead é preservado após a conversão.</small> : <small>Leads qualificados ou inativos não aceitam novos contatos.</small>}{fieldError?.field === "lead_id" && <span id="contact-association-error" className="form-field-error" role="alert">{fieldError.message}</span>}</label>}
        <label className={`form-field${fieldError?.field === "owner_name" ? " has-error" : ""}`}>Proprietário<input name="owner_name" maxLength={80} value={ownerName} onChange={(event) => setOwnerName(event.target.value)} aria-invalid={fieldError?.field === "owner_name"} aria-describedby={fieldError?.field === "owner_name" ? "contact-owner-error" : undefined} />{fieldError?.field === "owner_name" && <span id="contact-owner-error" className="form-field-error" role="alert">{fieldError.message}</span>}</label>
        <label className={`form-field${fieldError?.field === "do_not_send" ? " has-error" : ""}`}>Consentimento E-mail Marketing<select name="do_not_send" defaultValue={contact?.do_not_send === false ? "false" : "true"} aria-invalid={fieldError?.field === "do_not_send"} aria-describedby={fieldError?.field === "do_not_send" ? "contact-send-error" : undefined}><option value="true">Não enviar (sem consentimento)</option><option value="false">Envio autorizado</option></select>{fieldError?.field === "do_not_send" && <span id="contact-send-error" className="form-field-error" role="alert">{fieldError.message}</span>}</label>
        <label className={`form-field${fieldError?.field === "address_mode" ? " has-error" : ""}`}>Endereço<select name="address_mode" value={addressMode} onChange={(event) => setAddressMode(event.target.value as "own" | "headquarters")} aria-invalid={fieldError?.field === "address_mode"} aria-describedby={fieldError?.field === "address_mode" ? "contact-address-error" : undefined}><option value="headquarters">Matriz (herdado dinamicamente)</option><option value="own">Endereço próprio</option></select>{fieldError?.field === "address_mode" && <span id="contact-address-error" className="form-field-error" role="alert">{fieldError.message}</span>}</label>
         {addressMode === "own" && <>
            <label className="form-field">Rua<input name="street" value={ownAddress.street ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, street: event.target.value }))} /></label>
            <label className="form-field">Número<input name="street_number" value={ownAddress.street_number ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, street_number: event.target.value }))} /></label>
            <label className="form-field">Complemento<input name="complement" value={ownAddress.complement ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, complement: event.target.value }))} /></label>
            <label className="form-field">Bairro<input name="neighborhood" value={ownAddress.neighborhood ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, neighborhood: event.target.value }))} /></label>
            <label className="form-field">Cidade<input name="city" value={ownAddress.city ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, city: event.target.value }))} /></label>
            <label className="form-field">Estado<input name="state" value={ownAddress.state ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, state: event.target.value }))} /></label>
            <label className="form-field">CEP<input name="postal_code" value={ownAddress.postal_code ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, postal_code: event.target.value }))} /></label>
            <label className="form-field">País<input name="country" value={ownAddress.country ?? ""} onChange={(event) => setOwnAddress((current) => ({ ...current, country: event.target.value }))} /></label>
        </>}
        <label className="form-field">Cargo<input name="job_title" maxLength={200} defaultValue={contact?.job_title || ""} /></label>
        <label className="form-field">E-mail<input name="email" type="email" maxLength={254} defaultValue={contact?.email || ""} /></label>
        <label className="form-field">Telefone<input name="phone" type="tel" defaultValue={formatPhoneForDisplay(contact?.phone)} placeholder="(11) 91234-5678" onChange={(event) => { event.currentTarget.value = formatPhone(event.currentTarget.value); }} /></label>
        <label className="form-field">Celular<input name="mobile" type="tel" defaultValue={formatPhoneForDisplay(contact?.mobile)} placeholder="(11) 91234-5678" onChange={(event) => { event.currentTarget.value = formatPhone(event.currentTarget.value); }} /></label>
        <label className="form-field">Aniversário<input name="birthday" type="date" defaultValue={contact?.birthday?.slice(0, 10) || ""} /></label>
        <label className="form-field">LinkedIn<input name="linkedin_url" type="url" maxLength={500} defaultValue={contact?.linkedin_url || ""} /></label>
        <label className="form-field">Observações<textarea name="notes" maxLength={5000} defaultValue={contact?.notes || ""} /></label>
        <label className="form-field"><span className="contact-primary-checkbox"><input name="is_primary" type="checkbox" value="true" defaultChecked={contact?.is_primary} /> Contato principal</span></label>
      </div>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button" type="submit" disabled={saving}>{saving ? "Salvando…" : edit ? "Salvar contato" : "Cadastrar contato"}</button></form>
    </section>
  </main>;
}
