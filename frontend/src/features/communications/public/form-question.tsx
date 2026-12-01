"use client";

import { useState } from "react";
import { Check } from "lucide-react";

import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { scalePoints, type PublicField } from "./public-form-rules";

interface Props {
  field: PublicField;
  value: unknown;
  onChange: (value: unknown) => void;
  /** Escolha feita com o dedo ou o mouse: pode avançar sozinho. */
  onPick: () => void;
  labelledBy: string;
  describedBy?: string;
  invalid: boolean;
}

const MAX_TEXT = 10_000;
const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** Opção de toque grande. O input real fica por baixo, para teclado e leitor de tela. */
function Choice({
  type,
  name,
  label,
  checked,
  onToggle,
  onPick,
  compact,
}: {
  type: "radio" | "checkbox";
  name: string;
  label: string;
  checked: boolean;
  onToggle: () => void;
  onPick: () => void;
  compact?: boolean;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer select-none items-center rounded-2xl border bg-card text-[15px] transition active:scale-[0.99]",
        "has-focus-visible:ring-4 has-focus-visible:ring-primary/25",
        checked ? "border-primary bg-primary-soft text-foreground" : "border-border hover:border-border-strong",
        compact ? "min-h-13 justify-center font-medium tabular-nums" : "min-h-14 gap-3.5 px-4 py-3",
      )}
    >
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onToggle}
        // Setas do teclado também disparam clique, com detail 0: aí não avança sozinho.
        onClick={(event) => event.detail > 0 && onPick()}
        className="sr-only"
      />
      {compact ? null : (
        <span
          aria-hidden="true"
          className={cn(
            "grid size-6 shrink-0 place-items-center border transition",
            type === "radio" ? "rounded-full" : "rounded-[6px]",
            checked ? "border-primary bg-primary text-primary-foreground" : "border-border-strong",
          )}
        >
          {checked ? <Check className="size-4" strokeWidth={3} /> : null}
        </span>
      )}
      <span className="min-w-0 break-words">{label}</span>
    </label>
  );
}

function OtherOption({ field, value, options, onChange }: { field: PublicField; value: string; options: string[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(Boolean(value) && !options.includes(value));
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          onChange("");
        }}
        className="min-h-14 rounded-2xl border border-dashed border-border px-4 py-3 text-left text-[15px] text-muted-foreground hover:border-border-strong"
      >
        Outra resposta
      </button>
    );
  }
  return (
    <input
      autoFocus
      aria-label={`Outra resposta para: ${field.label}`}
      maxLength={255}
      className={cn(fieldControlClass, "min-h-14 rounded-2xl text-base")}
      placeholder="Escreva aqui"
      value={options.includes(value) ? "" : value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function ChoiceList({ field, value, onChange, onPick, labelledBy, describedBy }: Props) {
  const options = (field.config?.options ?? []).map(String);
  if (field.type === "checkbox") {
    const selected = Array.isArray(value) ? value.map(String) : [];
    return (
      <div role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} className="grid gap-2.5">
        {options.map((option) => {
          const on = selected.includes(option);
          return (
            <Choice
              key={option}
              type="checkbox"
              name={`field-${field.id}`}
              label={option}
              checked={on}
              onToggle={() => onChange(on ? selected.filter((item) => item !== option) : [...selected, option])}
              onPick={() => undefined}
            />
          );
        })}
      </div>
    );
  }
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} className="grid gap-2.5">
      {options.map((option) => (
        <Choice
          key={option}
          type="radio"
          name={`field-${field.id}`}
          label={option}
          checked={value === option}
          onToggle={() => onChange(option)}
          onPick={onPick}
        />
      ))}
      {field.config?.allow_other ? <OtherOption field={field} value={String(value ?? "")} options={options} onChange={onChange} /> : null}
    </div>
  );
}

function ScaleButtons({ field, value, onChange, onPick, labelledBy, describedBy, points }: Props & { points: number[] }) {
  // Até 6 pontos numa linha; acima disso, linhas que se completam, sem buraco no fim.
  const perRow = points.length <= 6 ? points.length : Math.ceil(points.length / Math.ceil(points.length / 7));
  const rows = Array.from({ length: Math.ceil(points.length / perRow) }, (_, row) => points.slice(row * perRow, (row + 1) * perRow));
  return (
    <div>
      <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} className="grid gap-2">
        {rows.map((row) => (
          <div key={row[0]} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}>
            {row.map((point) => (
              <Choice
                key={point}
                compact
                type="radio"
                name={`field-${field.id}`}
                label={String(point)}
                checked={value === point}
                onToggle={() => onChange(point)}
                onPick={onPick}
              />
            ))}
          </div>
        ))}
      </div>
      {field.config?.min_label || field.config?.max_label ? (
        <p className="mt-3 flex justify-between gap-4 text-[13px] text-muted-foreground">
          <span>
            <b className="font-medium text-foreground">{points[0]}</b> {field.config?.min_label}
          </span>
          <span className="text-right">
            {field.config?.max_label} <b className="font-medium text-foreground">{points.at(-1)}</b>
          </span>
        </p>
      ) : null}
    </div>
  );
}

/** O controle de uma pergunta, no tamanho certo para o dedo. */
export function FormQuestion(props: Props) {
  const { field, value, onChange, labelledBy, describedBy, invalid } = props;
  const points = field.type === "scale" ? scalePoints(field.config) : [];
  if (field.type === "radio" || field.type === "checkbox" || field.type === "select") return <ChoiceList {...props} />;
  if (points.length) return <ScaleButtons {...props} points={points} />;

  const text = String(value ?? "");
  const shared = {
    "aria-labelledby": labelledBy,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    "aria-required": field.required,
    value: text,
  };
  if (field.type === "long_text") {
    const limit = Math.min(field.config?.max_length ?? MAX_TEXT, MAX_TEXT);
    const near = text.length > limit * 0.8;
    return (
      <div>
        <textarea
          {...shared}
          rows={6}
          maxLength={limit}
          placeholder={field.placeholder || "Escreva do seu jeito"}
          className={cn(fieldTextareaClass, "min-h-40 rounded-2xl text-base")}
          onChange={(event) => onChange(event.target.value)}
        />
        {near ? (
          <p className="mt-1.5 text-right text-xs text-muted-foreground" aria-live="polite">
            {limit - text.length} caracteres restantes
          </p>
        ) : null}
      </div>
    );
  }
  const numeric = field.type === "number" || field.type === "scale";
  const input = (
    <input
      {...shared}
      type={field.type === "date" ? "date" : "text"}
      inputMode={numeric ? "decimal" : undefined}
      min={field.type === "date" && field.config?.allow_past === false ? today() : undefined}
      max={field.type === "date" && field.config?.allow_future === false ? today() : undefined}
      maxLength={field.type === "date" ? undefined : numeric ? 20 : Math.min(field.config?.max_length ?? 255, MAX_TEXT)}
      placeholder={field.placeholder || undefined}
      className={cn(fieldControlClass, "min-h-14 rounded-2xl text-base")}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  return field.config?.unit ? (
    <div className="flex items-center gap-3">
      {input}
      <span className="text-sm text-muted-foreground">{field.config.unit}</span>
    </div>
  ) : (
    input
  );
}
