"use client";

import { useId, useState } from "react";

export default function OpportunityOptionField({
  label, name, initialValue, options, onCreated,
}: {
  label: string;
  name: "technology" | "service_type";
  initialValue: string;
  options: string[];
  onCreated: (value: string) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(initialValue);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed.length > 80) {
      setError("Informe uma opção de até 80 caracteres.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/opportunities/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: name, name: trimmed }),
      });
      const body = await response.json();
      if (response.status === 409) {
        const existing = options.find((option) => option.toLocaleLowerCase("pt-BR") === trimmed.toLocaleLowerCase("pt-BR"));
        if (existing) {
          setValue(existing);
          setAdding(false);
          setDraft("");
          return;
        }
      }
      if (!response.ok) throw new Error(body.error || "Não foi possível salvar a opção.");
      onCreated(body.name);
      setValue(body.name);
      setAdding(false);
      setDraft("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a opção.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`form-field${error ? " has-error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} name={name} value={value} onChange={(event) => setValue(event.target.value)}>
        <option value="">Selecione</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      {adding ? (
        <div className="form-field-add-option">
          <input
            aria-label={`Nova opção para ${label}`}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
            value={draft}
            autoFocus
            onChange={(event) => { setDraft(event.target.value); setError(""); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void create(); } }}
          />
          {error && <span id={`${id}-error`} className="form-field-error" role="alert">{error}</span>}
          <button type="button" className="filter-button" disabled={saving} onClick={() => void create()}>
            {saving ? "Salvando..." : "Salvar opção"}
          </button>
          <button type="button" className="subtle-button" onClick={() => { setAdding(false); setDraft(""); setError(""); }}>Cancelar</button>
        </div>
      ) : (
        <button type="button" className="subtle-button" onClick={() => setAdding(true)}>+ Adicionar opção</button>
      )}
    </div>
  );
}
