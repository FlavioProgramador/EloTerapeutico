"use client";

import { ChevronLeft, ChevronRight, FileText, Plus, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";

export const fieldClass =
  "h-10 rounded-full border border-border bg-card px-4 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-4 focus:ring-brand/15";

export const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2";

export const cardClass =
  "rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]";

export const iconButtonClass = `rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`;

export const dangerIconButtonClass = `rounded-md p-2 text-muted-foreground hover:bg-danger/10 hover:text-danger ${focusRingClass}`;

const STATUS_STYLES: Record<string, string> = {
  active: "border-success/20 bg-success/10 text-success",
  completed: "border-success/20 bg-success/10 text-success",
  draft: "border-warning/20 bg-warning/10 text-warning",
  processing: "border-primary/20 bg-primary/10 text-primary",
  failed: "border-destructive/20 bg-destructive/10 text-destructive",
  cancelled: "border-border bg-secondary text-muted-foreground",
  inactive: "border-border bg-secondary text-muted-foreground",
  archived: "border-border bg-secondary text-muted-foreground",
};

export function StatusBadge({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold ${STATUS_STYLES[status] ?? STATUS_STYLES.inactive}`}
    >
      {label}
    </span>
  );
}

export function LoadingState() {
  return (
    <div role="status" className={`space-y-3 ${cardClass} p-4`}>
      {[1, 2, 3].map((item) => (
        <div key={item} className="h-14 animate-pulse rounded-lg bg-secondary" />
      ))}
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-danger/20 bg-danger/5 px-6 py-12 text-center">
      <XCircle className="mx-auto h-8 w-8 text-danger" />
      <h3 className="mt-3 text-sm font-bold text-foreground">Não foi possível carregar os dados</h3>
      <p className="mt-1 text-xs text-muted-foreground">Verifique a conexão e tente novamente.</p>
      <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}>
        Tentar novamente
      </Button>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
  icon: Icon = FileText,
}: {
  title: string;
  description: string;
  primaryLabel: string;
  secondaryLabel?: string;
  onPrimary: () => void;
  onSecondary?: () => void;
  icon?: typeof FileText;
}) {
  return (
    <div className={`${cardClass} px-6 py-14 text-center`}>
      <span className="mx-auto grid h-[52px] w-[52px] place-items-center rounded-2xl border border-border bg-secondary text-muted-foreground">
        <Icon className="h-[22px] w-[22px]" />
      </span>
      <h3 className="mt-4 text-[15px] font-medium text-foreground">{title}</h3>
      <p className="mx-auto mt-1 max-w-[44ch] text-[13.5px] leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {secondaryLabel && onSecondary && (
          <Button variant="outline" size="sm" onClick={onSecondary}>
            {secondaryLabel}
          </Button>
        )}
        <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={onPrimary}>
          {primaryLabel}
        </Button>
      </div>
    </div>
  );
}

export function SectionHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-[15px] font-medium text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className={`grid h-9 w-9 place-items-center rounded-lg border border-border bg-card disabled:opacity-40 ${focusRingClass}`}
        aria-label="Página anterior"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span>
        Página {page} de {totalPages}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        className={`grid h-9 w-9 place-items-center rounded-lg border border-border bg-card disabled:opacity-40 ${focusRingClass}`}
        aria-label="Próxima página"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

export function totalPages(count: number, pageSize: number) {
  return Math.max(1, Math.ceil(count / pageSize));
}
