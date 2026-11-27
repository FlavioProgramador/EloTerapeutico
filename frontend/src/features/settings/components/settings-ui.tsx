"use client";

import * as React from "react";
import { AlertCircle, Loader2, RotateCcw, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FieldHint, FieldLabel } from "@/components/ui/form-kit";
import { cn } from "@/lib/utils";

/** Bloco de uma seção de Configurações: título, explicação e conteúdo. */
export function SettingsCard({
  title,
  description,
  action,
  children,
  className,
  id,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = React.useId();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="text-base font-semibold text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Rótulo, controle, ajuda e erro de um campo, com ids de acessibilidade ligados. */
export function Field({
  label,
  hint,
  error,
  required,
  optional,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  optional?: boolean;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = React.useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <FieldLabel htmlFor={id} required={required} optional={optional}>
        {label}
      </FieldLabel>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {error ? (
        <FieldHint id={`${id}-error`} tone="error">
          {error}
        </FieldHint>
      ) : hint ? (
        <FieldHint id={`${id}-hint`}>{hint}</FieldHint>
      ) : null}
    </div>
  );
}

/** Barra de salvar que aparece quando há alterações, fixa no rodapé da seção. */
export function SaveBar({
  dirty,
  saving,
  onSave,
  onDiscard,
  label = "Salvar alterações",
  disabled,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        "mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl py-3 transition",
        dirty ? "sticky bottom-3 z-10 border border-primary/40 bg-card px-4 shadow-lg shadow-black/10" : "px-0",
      )}
      role="region"
      aria-label="Salvar alterações"
    >
      <p className={cn("flex items-center gap-2 text-sm", dirty ? "text-foreground" : "text-muted-foreground")} aria-live="polite">
        {dirty ? (
          <>
            <span className="size-2 rounded-full bg-primary" aria-hidden="true" /> Alterações não salvas
          </>
        ) : (
          "Tudo salvo"
        )}
      </p>
      <div className="flex gap-2">
        {dirty ? (
          <Button type="button" variant="ghost" onClick={onDiscard} disabled={saving} leftIcon={<RotateCcw className="h-4 w-4" />}>
            Descartar
          </Button>
        ) : null}
        <Button
          type="button"
          onClick={onSave}
          disabled={!dirty || saving || disabled}
          leftIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        >
          {saving ? "Salvando…" : label}
        </Button>
      </div>
    </div>
  );
}

export function SectionSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-40 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

export function SectionError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-soft/40 p-5">
      <p className="flex items-center gap-2 text-sm text-foreground">
        <AlertCircle className="h-4 w-4 text-danger" /> {message}
      </p>
      {onRetry ? (
        <Button type="button" variant="outline" onClick={onRetry}>
          Tentar de novo
        </Button>
      ) : null}
    </div>
  );
}

/** Aviso discreto de que o papel atual só permite ver. */
export function ReadOnlyNotice({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 rounded-xl border border-border bg-secondary/50 px-4 py-3 text-sm text-muted-foreground">{children}</p>
  );
}

/** Estado de formulário com "sujo", descartar e reidratação quando o servidor muda. */
export function useFormState<T>(source: T | undefined) {
  const [form, setForm] = React.useState<T | undefined>(source);
  const [base, setBase] = React.useState<T | undefined>(source);
  const sourceKey = source === undefined ? "" : JSON.stringify(source);
  const baseKey = base === undefined ? "" : JSON.stringify(base);

  // Quando o dado do servidor muda (após salvar ou recarregar), passa a ser a nova base.
  if (sourceKey !== baseKey && source !== undefined) {
    setBase(source);
    setForm(source);
  }

  const dirty = form !== undefined && JSON.stringify(form) !== baseKey;
  const update = React.useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setForm((current) => (current === undefined ? current : { ...current, [key]: value }));
  }, []);
  const discard = React.useCallback(() => setForm(base), [base]);
  return { form, setForm, update, dirty, discard };
}
