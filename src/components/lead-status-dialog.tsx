"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import Field from "@/components/form-field";
import { useAnimatedDialog } from "@/components/use-animated-dialog";
import { LEAD_DISQUALIFICATION_REASONS } from "@/lib/lead-status";
import { formatCurrencyInput, parseCurrencyInput } from "@/lib/masks";

export default function LeadStatusDialog({
  lead,
  target,
  onClose,
  onSaved,
  inRecord = false,
  unsaved = false,
}: {
  lead: { id: string; company_name: string };
  target: "Qualificado" | "Desqualificado";
  onClose: () => void;
  onSaved: (reason?: string) => void;
  inRecord?: boolean;
  unsaved?: boolean;
}) {
  const router = useRouter();
  const { dialog, close } = useAnimatedDialog();
  const titleId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [hours, setHours] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const converting = target === "Qualificado";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || (converting && unsaved)) return;
    const invalid: Record<string, string> = {};
    if (!converting && !reason)
      invalid.reason = "Selecione o motivo da desqualificação.";
    if (converting) {
      if (!name.trim()) invalid.name = "Informe o nome da oportunidade.";
      if (
        hours.trim() &&
        (!Number.isFinite(Number(hours)) || Number(hours) < 0)
      )
        invalid.hours = "Informe horas de projeto como número não negativo.";
    }
    setErrors(invalid);
    setError("");
    if (Object.keys(invalid).length) return;
    submitting.current = true;
    setSaving(true);
    try {
      const response = await fetch(
        `/api/leads/${lead.id}${converting ? "/convert" : ""}`,
        {
          method: converting ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            converting
              ? {
                  name: name.trim(),
                  value: parseCurrencyInput(value),
                  project_hours: hours.trim(),
                }
              : { status: target, disqualification_reason: reason },
          ),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Não foi possível salvar o lead.");
      close(() => {
        if (converting) {
          router.push("/oportunidades");
          router.refresh();
        }
        onSaved(converting ? undefined : reason);
      });
    } catch (failure) {
      const message =
        failure instanceof Error
          ? failure.message
          : "Não foi possível salvar o lead.";
      // A API legada retorna uma mensagem, sem mapa de campos.
      if (message === "Informe o nome da oportunidade.")
        setErrors({ name: message });
      else if (message.includes("project_hours")) setErrors({ hours: message });
      else if (message.includes("value")) setErrors({ value: message });
      else if (message.includes("desqualificação"))
        setErrors({ reason: message });
      else setError(message);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="lead-status-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting.current) close(onClose);
      }}
    >
      <form
        className="client-form"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <h2 id={titleId}>
          {converting ? "Criar oportunidade" : "Desqualificar lead"}
        </h2>
        <p>{lead.company_name}</p>
        {converting ? (
          <>
            <p>
              A empresa, o contato e a oportunidade só serão criados após
              confirmar.
            </p>
            <div className="form-grid">
              <Field
                label="Nome da oportunidade *"
                required
                value={name}
                onChange={setName}
                error={errors.name}
              />
              <Field
                label="Valor (R$)"
                value={value}
                onChange={setValue}
                format={formatCurrencyInput}
                error={errors.value}
              />
              <Field
                label="Horas de projeto"
                value={hours}
                onChange={setHours}
                error={errors.hours}
              />
            </div>
            {unsaved && (
              <p className="form-error" role="alert">
                Salve as alterações da ficha antes de converter o lead.
              </p>
            )}
            {!inRecord && (
              <Link className="text-link" href={`/leads/${lead.id}/editar`}>
                Editar dados do contato na ficha do Lead
              </Link>
            )}
          </>
        ) : (
          <div className={`form-field${errors.reason ? " has-error" : ""}`}>
            <label htmlFor={reasonId}>Motivo da desqualificação *</label>
            <select
              id={reasonId}
              value={reason}
              required
              onChange={(event) => setReason(event.target.value)}
              aria-invalid={errors.reason ? true : undefined}
              aria-describedby={errors.reason ? `${reasonId}-error` : undefined}
            >
              <option value="">Selecione</option>
              {LEAD_DISQUALIFICATION_REASONS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            {errors.reason && (
              <span
                id={`${reasonId}-error`}
                className="form-field-error"
                role="alert"
              >
                {errors.reason}
              </span>
            )}
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="lead-conversion-actions">
          <button
            type="button"
            className="filter-button"
            disabled={saving}
            onClick={() => close(onClose)}
          >
            Cancelar
          </button>
          <button
            className="primary-button"
            disabled={saving || (converting && unsaved)}
          >
            {saving
              ? "Salvando..."
              : converting
                ? "Criar oportunidade"
                : "Confirmar desqualificação"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
