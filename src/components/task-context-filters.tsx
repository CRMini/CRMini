"use client";

import { useState } from "react";
import type { TaskContext } from "@/lib/repositories/contracts";

type ContextType = TaskContext["type"];
type TaskWithContext = {
  context?: TaskContext;
  context_name?: string | null;
  contact_name?: string | null;
  company_name?: string | null;
};

export const taskContextLabels: Record<ContextType, string> = {
  company: "Empresa",
  contact: "Contato",
  opportunity: "Oportunidade",
  lead: "Lead",
};

export function taskContextName(task: TaskWithContext) {
  if (!task.context) return "Sem vínculo";
  return task.context_name ||
    (task.context.type === "contact" ? task.contact_name : task.company_name) ||
    taskContextLabels[task.context.type];
}

export function useTaskContextFilters<T extends TaskWithContext>(
  tasks: T[],
  availableOptions?: Array<{ type: ContextType; id: string; label: string }>,
  onChange?: () => void,
  optionsPending = false,
) {
  const [type, setType] = useState<ContextType | "">("");
  const [id, setId] = useState("");
  const matchingType = type ? tasks.filter((task) => task.context?.type === type) : tasks;
  const options = new Map<string, string>();
  if (type && availableOptions) {
    for (const option of availableOptions) {
      if (option.type === type) options.set(option.id, option.label);
    }
  } else if (type) {
    for (const task of matchingType) {
      if (task.context) options.set(task.context.id, taskContextName(task));
    }
  }
  const fields = (
    <>
      <label>
        <span>Tipo de vínculo</span>
        <select aria-label="Filtrar por tipo de vínculo" value={type} onChange={(event) => {
          onChange?.();
          setType(event.target.value as ContextType | "");
          setId("");
        }}>
          <option value="">Todos</option>
          {Object.entries(taskContextLabels).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label>
        <span>Registro vinculado</span>
        <select aria-label="Filtrar por registro vinculado" value={id} disabled={!type || optionsPending}
          onChange={(event) => { onChange?.(); setId(event.target.value); }}>
          <option value="">Todos</option>
          {[...options.entries()]
            .sort(([, left], [, right]) => left.localeCompare(right, "pt-BR"))
            .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </>
  );
  return {
    fields, type, id,
    rows: id ? matchingType.filter((task) => task.context?.id === id) : matchingType,
  };
}
