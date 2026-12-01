"use client";

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, Search, X } from "lucide-react";

import { foldSearch } from "@/lib/masks";
import { cn } from "@/lib/utils";
import type { Patient } from "@/types";

import { patientsService } from "../services/patients.service";

type PatientOption = Pick<Patient, "id" | "full_name"> & {
  social_name?: string;
  masked_cpf?: string | null;
  phone?: string | null;
  email?: string | null;
};

/** Linha de apoio para diferenciar homônimos e mostrar por que o paciente apareceu. */
function patientDetail(patient: PatientOption) {
  return [patient.masked_cpf, patient.phone, patient.email].filter(Boolean).join(" · ");
}

function patientLabel(patient?: PatientOption | null) {
  if (!patient) return "";
  return patient.social_name || patient.full_name;
}

/**
 * Escolha de paciente com busca. Pesquisa no servidor (sem o limite de uma
 * página só), aceita nome sem acento e funciona pelo teclado: setas, Enter e Esc.
 */
export function PatientCombobox({
  value,
  onChange,
  patients = [],
  label = "Paciente",
  placeholder = "Buscar paciente pelo nome",
  error,
  required = false,
  disabled = false,
  allowClear = true,
  className,
  inputClassName,
  hideLabel = false,
}: {
  value: number | string | null | undefined;
  onChange: (patientId: number | undefined, patient?: PatientOption) => void;
  /** Pacientes já carregados pela tela; servem para mostrar o nome do valor atual. */
  patients?: PatientOption[];
  label?: string;
  placeholder?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  className?: string;
  inputClassName?: string;
  hideLabel?: boolean;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<PatientOption | null>(null);
  const deferred = useDeferredValue(query.trim());
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedId = value === "" || value === null || value === undefined ? undefined : Number(value);

  const remote = useQuery({
    queryKey: ["patients", "combobox", deferred],
    queryFn: () => patientsService.list({ search: deferred || undefined, status: "active", page_size: 20 }),
    enabled: open,
    staleTime: 30_000,
  });

  const options = useMemo(() => {
    const fromServer = (remote.data?.results ?? []) as PatientOption[];
    // A resposta do servidor já vem filtrada por nome (sem acento), CPF, e-mail e
    // telefone; filtrar de novo pelo nome escondia quem foi achado por CPF ou e-mail.
    if (fromServer.length || remote.isFetched) return fromServer.slice(0, 20);
    const needle = foldSearch(deferred);
    return patients.filter((patient) => !needle || foldSearch(patientLabel(patient)).includes(needle)).slice(0, 20);
  }, [remote.data, remote.isFetched, patients, deferred]);

  const selected =
    (picked && picked.id === selectedId ? picked : null) ??
    patients.find((patient) => patient.id === selectedId) ??
    ((remote.data?.results ?? []) as PatientOption[]).find((patient) => patient.id === selectedId) ??
    null;

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function choose(patient: PatientOption) {
    setPicked(patient);
    onChange(patient.id, patient);
    setQuery("");
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((current) => Math.min(current + 1, Math.max(options.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(current - 1, 0));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
    }
  }

  const display = open ? query : patientLabel(selected);

  return (
    <div ref={wrapperRef} className={cn("relative flex w-full flex-col gap-1.5", className)}>
      {hideLabel ? null : (
        <label htmlFor={id} className="flex items-baseline gap-0.5 text-sm font-medium text-foreground">
          {label}
          {required ? (
            <span aria-hidden="true" className="text-primary">
              *
            </span>
          ) : null}
        </label>
      )}
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-label={hideLabel ? label : undefined}
          aria-required={required || undefined}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={error ? true : undefined}
          aria-activedescendant={open && options[active] ? `${id}-opt-${options[active].id}` : undefined}
          autoComplete="off"
          disabled={disabled}
          value={display}
          placeholder={selected && !open ? patientLabel(selected) : placeholder}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className={cn(
            "h-11 w-full rounded-xl border border-border bg-card pl-10 pr-16 text-sm text-foreground outline-none transition placeholder:text-muted-foreground hover:border-border-strong focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60",
            error && "border-danger hover:border-danger focus:border-danger focus:ring-danger/15",
            inputClassName,
          )}
        />
        <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {remote.isFetching && open ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
          {allowClear && selected && !disabled ? (
            <button
              type="button"
              aria-label="Limpar paciente"
              onClick={() => {
                setPicked(null);
                onChange(undefined);
                setQuery("");
                inputRef.current?.focus();
              }}
              className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <ChevronsUpDown className="mr-1.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          )}
        </span>
      </div>
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-[0_20px_40px_-20px_rgba(0,0,0,0.45)]"
        >
          {options.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted-foreground">
              {remote.isFetching ? "Buscando..." : deferred ? `Nenhum paciente ativo com "${deferred}".` : "Nenhum paciente ativo."}
            </li>
          ) : (
            options.map((patient, index) => (
              <li
                key={patient.id}
                id={`${id}-opt-${patient.id}`}
                role="option"
                aria-selected={patient.id === selectedId}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(patient)}
                onMouseEnter={() => setActive(index)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm",
                  index === active ? "bg-secondary" : "",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate">{patientLabel(patient)}</span>
                  {patientDetail(patient) ? (
                    <span className="block truncate text-xs text-muted-foreground">{patientDetail(patient)}</span>
                  ) : null}
                </span>
                {patient.id === selectedId ? <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
      {error ? (
        <span role="alert" className="text-xs font-medium text-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}
