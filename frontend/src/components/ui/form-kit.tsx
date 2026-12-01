"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";

/** Rótulo com marca de obrigatório ou "opcional" à direita. */
export function FieldLabel({
  htmlFor,
  children,
  required,
  optional,
  className,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={cn("flex items-baseline gap-0.5 text-[13px] font-medium text-foreground", className)}>
      {children}
      {required ? (
        <span aria-hidden="true" className="text-primary">
          *
        </span>
      ) : null}
      {optional ? <span className="ml-auto text-xs font-normal text-muted-foreground">opcional</span> : null}
    </label>
  );
}

/** Texto de ajuda, de erro ou de confirmação logo abaixo do campo. */
export function FieldHint({
  id,
  tone = "muted",
  children,
}: {
  id?: string;
  tone?: "muted" | "error" | "success";
  children: React.ReactNode;
}) {
  return (
    <span
      id={id}
      role={tone === "error" ? "alert" : undefined}
      className={cn(
        "text-xs",
        tone === "muted" && "text-muted-foreground",
        tone === "error" && "font-medium text-danger",
        tone === "success" && "text-success",
      )}
    >
      {tone === "error" ? "⚠ " : tone === "success" ? "✓ " : null}
      {children}
    </span>
  );
}

/** Título de seção numerada ("1 · O QUE É"). */
export function FormSection({
  step,
  title,
  children,
  className,
}: {
  step?: number;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("border-b border-dashed border-border py-4 first:pt-1 last:border-b-0", className)}>
      <h3 className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {step ? (
          <span className="grid size-5 place-items-center rounded-md border border-border bg-secondary/60 text-[10.5px] tracking-normal text-foreground">
            {step}
          </span>
        ) : null}
        {title}
      </h3>
      <div className="grid gap-3.5">{children}</div>
    </section>
  );
}

/** Escolha entre poucas opções grandes (ex.: Receita ou Despesa). */
export function ChoiceCards<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; title: string; description?: string; icon?: React.ReactNode; tone?: string }>;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2.5 sm:grid-cols-2">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex items-center gap-2.5 rounded-2xl border bg-card p-3 text-left transition",
              on ? "border-primary ring-[3px] ring-primary/15" : "border-border hover:border-border-strong",
            )}
          >
            {option.icon ? (
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-[10px]", option.tone)}>{option.icon}</span>
            ) : null}
            <span>
              <span className="block text-[13.5px] font-medium">{option.title}</span>
              {option.description ? <span className="block text-xs text-muted-foreground">{option.description}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Botões de escolha rápida (categoria, forma de pagamento...). */
export function ChipGroup<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-[12.5px] transition",
              on
                ? "border-primary bg-primary-soft text-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Linha com chave liga/desliga e explicação. */
export function SwitchRow({
  checked,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-3.5 py-3 text-left transition hover:border-border-strong"
    >
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium">{title}</span>
        {description ? <span className="block text-xs text-muted-foreground">{description}</span> : null}
      </span>
      <span
        aria-hidden="true"
        className={cn("relative ml-auto h-6 w-10 shrink-0 rounded-full transition-colors", checked ? "bg-success" : "bg-border-strong")}
      >
        <span className={cn("absolute top-[3px] size-[18px] rounded-full bg-white shadow transition-[left]", checked ? "left-[19px]" : "left-[3px]")} />
      </span>
    </button>
  );
}

/** "Daqui a 5 dias · domingo" para uma data AAAA-MM-DD. */
export function relativeDueLabel(isoDate: string, today = new Date()) {
  if (!isoDate) return "";
  const date = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  const diff = Math.round((date.getTime() - base.getTime()) / 86_400_000);
  const weekday = date.toLocaleDateString("pt-BR", { weekday: "long" });
  const when =
    diff === 0 ? "Hoje" : diff === 1 ? "Amanhã" : diff > 0 ? `Daqui a ${diff} dias` : diff === -1 ? "Ontem" : `Há ${-diff} dias`;
  return `${when} · ${weekday}`;
}
