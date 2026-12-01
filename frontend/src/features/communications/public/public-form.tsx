"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { emptyAnswer, scalePoints, type PublicField } from "./public-form-rules";

const inputClass = cn("mt-2", fieldControlClass);

interface FieldProps {
  field: PublicField;
  value: unknown;
  onChange: (value: unknown) => void;
}

function FieldTitle({ field }: { field: PublicField }) {
  return (
    <>
      {field.label}
      {field.required ? (
        <span className="text-destructive" aria-hidden="true">
          {" "}
          *
        </span>
      ) : null}
      {field.help_text ? (
        <span className="mt-1 block text-xs font-normal text-muted-foreground">{field.help_text}</span>
      ) : null}
    </>
  );
}

/** Grupo de opções: fieldset, para o clique no título não marcar a primeira opção. */
function Options({ field, value, onChange }: FieldProps) {
  const multiple = field.type === "checkbox";
  const scale = field.type === "scale";
  const options = scale ? scalePoints(field.config) : (field.config?.options ?? []);
  const selected = Array.isArray(value) ? value.map(String) : [];
  const toggle = (option: string, checked: boolean) =>
    onChange(checked ? [...selected, option] : selected.filter((item) => item !== option));
  return (
    <fieldset>
      <legend className="text-sm font-semibold">
        <FieldTitle field={field} />
      </legend>
      <div className={cn("mt-2", scale ? "flex flex-wrap gap-2" : "grid gap-2")}>
        {options.map((option) => (
          <label
            key={String(option)}
            className={cn(
              "flex cursor-pointer items-center gap-2.5 rounded-xl border border-border p-3 text-sm transition hover:border-primary/40 has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-2 has-focus-visible:ring-ring",
              scale && "min-w-11 justify-center",
            )}
          >
            <input
              type={multiple ? "checkbox" : "radio"}
              name={`field-${field.id}`}
              checked={multiple ? selected.includes(String(option)) : value === option}
              required={field.required && !multiple}
              onChange={(event) => (multiple ? toggle(String(option), event.target.checked) : onChange(option))}
              className={scale ? "sr-only" : "size-4 accent-primary"}
            />
            {option}
          </label>
        ))}
      </div>
      {scale && (field.config?.min_label || field.config?.max_label) ? (
        <p className="mt-1.5 flex justify-between text-xs text-muted-foreground">
          <span>{field.config?.min_label}</span>
          <span>{field.config?.max_label}</span>
        </p>
      ) : null}
    </fieldset>
  );
}

function Field(props: FieldProps) {
  const { field, value, onChange } = props;
  if (field.type === "heading") {
    return (
      <div className="border-b border-border pb-2">
        <h2 className="text-base font-semibold">{field.label}</h2>
        {field.help_text ? <p className="mt-1 text-sm text-muted-foreground">{field.help_text}</p> : null}
      </div>
    );
  }
  if (field.type === "radio" || field.type === "checkbox") return <Options {...props} />;
  if (field.type === "scale" && scalePoints(field.config).length) return <Options {...props} />;

  const text = String(value ?? "");
  let control;
  if (field.type === "long_text") {
    control = (
      <textarea
        className={cn(inputClass, "min-h-28")}
        required={field.required}
        placeholder={field.placeholder}
        maxLength={10000}
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else if (field.type === "select") {
    control = (
      <select className={inputClass} required={field.required} value={text} onChange={(event) => onChange(event.target.value)}>
        <option value="">Selecione...</option>
        {(field.config?.options ?? []).map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    );
  } else {
    const numeric = field.type === "number" || field.type === "scale";
    control = (
      <input
        className={inputClass}
        type={field.type === "date" ? "date" : numeric ? "number" : "text"}
        min={numeric ? field.config?.min : undefined}
        max={numeric ? field.config?.max : undefined}
        step={numeric ? (field.config?.step ?? "any") : undefined}
        required={field.required}
        placeholder={field.placeholder}
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <label className="block text-sm font-semibold">
      <FieldTitle field={field} />
      {control}
    </label>
  );
}

interface Props {
  form: { name: string; description?: string; fields: PublicField[] };
  /** Devolve a mensagem de erro, ou nulo quando foi enviado. */
  onSubmit: (answers: Record<string, unknown>) => Promise<string | null>;
}

/** Formulário respondido pelo paciente. Uma falha no envio não apaga o que ele escreveu. */
export function PublicForm({ form, onSubmit }: Props) {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    const missing = form.fields.find(
      (field) => field.required && field.type !== "heading" && emptyAnswer(answers[String(field.id)]),
    );
    if (missing) {
      setError(`Responda: ${missing.label}`);
      return;
    }
    setError("");
    setSubmitting(true);
    setError((await onSubmit(answers)) ?? "");
    setSubmitting(false);
  }

  return (
    <form
      className="mt-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h1 className="text-2xl font-bold">{form.name}</h1>
      {form.description ? <p className="mt-2 text-sm text-muted-foreground">{form.description}</p> : null}
      <div className="mt-7 grid gap-6">
        {form.fields.map((field) => (
          <Field
            key={field.id}
            field={field}
            value={answers[String(field.id)]}
            onChange={(value) => setAnswers((current) => ({ ...current, [String(field.id)]: value }))}
          />
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-6 rounded-xl bg-danger-soft px-3.5 py-2.5 text-center text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={submitting}
        className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-70"
      >
        {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        Enviar formulário
      </button>
    </form>
  );
}
