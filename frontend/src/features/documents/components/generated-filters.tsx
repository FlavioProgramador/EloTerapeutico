"use client";

import { X } from "lucide-react";

import type { Patient } from "@/types";

export type DeliveryFilter =
  "" | "not_sent" | "waiting" | "expired" | "downloaded";

export interface GeneratedFilterValues {
  patient?: number;
  delivery: DeliveryFilter;
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_GENERATED_FILTERS: GeneratedFilterValues = {
  delivery: "",
  dateFrom: "",
  dateTo: "",
};

export function hasGeneratedFilters(values: GeneratedFilterValues) {
  return Boolean(
    values.patient || values.delivery || values.dateFrom || values.dateTo,
  );
}

const DELIVERY_OPTIONS: { value: DeliveryFilter; label: string }[] = [
  { value: "", label: "Com o paciente: todos" },
  { value: "not_sent", label: "Não enviados" },
  { value: "waiting", label: "Enviados, sem download" },
  { value: "expired", label: "Link vencido" },
  { value: "downloaded", label: "Baixados" },
];

/** Filtros da aba Emitidos: paciente, situação do envio e período de emissão. */
export function GeneratedFilters({
  patients,
  values,
  onChange,
  fieldClass,
}: {
  patients: Patient[];
  values: GeneratedFilterValues;
  onChange: (next: GeneratedFilterValues) => void;
  fieldClass: string;
}) {
  const set = (patch: Partial<GeneratedFilterValues>) =>
    onChange({ ...values, ...patch });
  const invalidRange = Boolean(
    values.dateFrom && values.dateTo && values.dateFrom > values.dateTo,
  );

  return (
    <div
      className="flex flex-wrap items-end gap-2"
      role="group"
      aria-label="Filtros dos documentos emitidos"
    >
      <select
        className={`${fieldClass} max-w-56`}
        value={values.patient ? String(values.patient) : ""}
        onChange={(event) =>
          set({ patient: Number(event.target.value) || undefined })
        }
        aria-label="Filtrar por paciente"
      >
        <option value="">Todos os pacientes</option>
        {patients.map((patient) => (
          <option key={patient.id} value={patient.id}>
            {patient.full_name}
          </option>
        ))}
      </select>
      <select
        className={fieldClass}
        value={values.delivery}
        onChange={(event) =>
          set({ delivery: event.target.value as DeliveryFilter })
        }
        aria-label="Filtrar pela situação com o paciente"
      >
        {DELIVERY_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        De
        <input
          type="date"
          className={fieldClass}
          value={values.dateFrom}
          max={values.dateTo || undefined}
          onChange={(event) => set({ dateFrom: event.target.value })}
          aria-label="Emitidos a partir de"
          aria-invalid={invalidRange || undefined}
        />
      </label>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        até
        <input
          type="date"
          className={fieldClass}
          value={values.dateTo}
          min={values.dateFrom || undefined}
          onChange={(event) => set({ dateTo: event.target.value })}
          aria-label="Emitidos até"
          aria-invalid={invalidRange || undefined}
        />
      </label>
      {hasGeneratedFilters(values) && (
        <button
          type="button"
          onClick={() => onChange(EMPTY_GENERATED_FILTERS)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Limpar filtros
        </button>
      )}
      {invalidRange && (
        <p role="alert" className="w-full text-xs text-danger">
          A data inicial é depois da final.
        </p>
      )}
    </div>
  );
}
