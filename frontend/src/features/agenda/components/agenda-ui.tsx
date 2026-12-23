"use client";

import { ChevronDown, Search, X } from "lucide-react";
import { cn, parseDate } from "@/lib/utils";
import type { AgendaPagination, AppointmentStatus } from "../types";
import { fieldControlClass } from "@/lib/form-styles";

export const fieldClass = fieldControlClass;

export function Toolbar({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3 shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
      {children}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative min-w-[220px] flex-1 sm:max-w-[420px]">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={cn(
          "h-10 w-full rounded-full border border-border bg-card pl-10 text-sm outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-4 focus:ring-brand/15",
          value ? "pr-9" : "pr-3",
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-full p-1 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
          aria-label="Limpar busca"
          data-hint="Limpar"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function FilterSelect({
  value,
  onChange,
  label,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="relative inline-flex">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "h-9 appearance-none rounded-full border border-border bg-card pl-3.5 pr-8 text-[13px] text-muted-foreground outline-none transition hover:text-foreground focus:border-brand focus:ring-4 focus:ring-brand/15",
          value && "border-foreground bg-foreground text-background hover:text-background",
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2",
          value ? "text-background" : "text-muted-foreground",
        )}
      />
    </label>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold text-foreground">{label}</span>
      {children}
      {hint && (
        <span className="block text-xs text-muted-foreground">{hint}</span>
      )}
    </label>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-medium text-muted-foreground">
      {children}
    </p>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-start justify-between gap-4 rounded-lg border border-border bg-secondary/10 p-3 ${
        disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer"
      }`}
    >
      <span>
        <strong className="block text-sm font-medium">{label}</strong>
        {description && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-4 accent-[hsl(var(--primary))]"
      />
    </label>
  );
}

export function TableShell({
  loading,
  empty,
  emptyText,
  children,
}: {
  loading: boolean;
  empty: boolean;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
      {loading ? (
        <div className="animate-pulse space-y-2 p-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-14 rounded-lg bg-secondary" />
          ))}
        </div>
      ) : empty ? (
        <div className="grid min-h-48 place-items-center p-8 text-sm text-muted-foreground">
          {emptyText}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

const statusLabels: Record<string, string> = {
  scheduled: "Sem confirmação",
  confirmed: "Confirmada",
  completed: "Realizada",
  missed: "Faltou",
  cancelled: "Cancelada",
  rescheduled: "Remarcada",
  active: "Ativo",
  paused: "Pausado",
  ended: "Encerrado",
  expired: "Expirado",
  no_show: "Paciente não compareceu",
  pending: "Pendente",
  available: "Disponível",
  waiting: "Aguardando",
  in_progress: "Em andamento",
  finished: "Finalizada",
};

export function StatusBadge({
  status,
}: {
  status: string | AppointmentStatus;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs before:size-1.5 before:rounded-full before:bg-current before:opacity-80",
        status === "confirmed" || status === "active" || status === "available"
          ? "bg-primary-soft text-primary"
          : status === "scheduled" || status === "pending" || status === "waiting" || status === "paused"
            ? "bg-warning-soft text-warning"
            : status === "completed" || status === "finished"
              ? "bg-success-soft text-success"
              : status === "missed" || status === "expired" || status === "no_show"
                ? "bg-danger-soft text-danger"
                : "bg-secondary text-muted-foreground",
      )}
    >
      {statusLabels[status] || status}
    </span>
  );
}

export function PaginationSummary({ page }: { page?: AgendaPagination }) {
  if (!page) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Mostrando {page.count} registro{page.count === 1 ? "" : "s"} · Página{" "}
      {page.current_page} de {Math.max(page.total_pages, 1)}
    </p>
  );
}

export function formatDate(value: string | Date) {
  return parseDate(value).toLocaleDateString("pt-BR");
}

export function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
