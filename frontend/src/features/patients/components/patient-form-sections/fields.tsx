"use client";

import { createContext, useContext } from "react";
import type { FieldPath, FieldPathValue, UseFormReturn } from "react-hook-form";

import { fieldControlClass } from "@/lib/form-styles";

import type { PatientFormData } from "../../schemas/patient.schemas";
import { applyPatientMask, type PatientFieldMask } from "../patient-form-formatters";

type FieldName = FieldPath<PatientFormData>;

type PatientFormContextValue = {
  form: UseFormReturn<PatientFormData>;
  /** Prefixo dos ids do formulário (de useId), para rótulos e mensagens de erro. */
  baseId: string;
  /** Data de hoje (AAAA-MM-DD), limite dos campos de data. */
  today: string;
};

const PatientFormContext = createContext<PatientFormContextValue | null>(null);

export const PatientFormProvider = PatientFormContext.Provider;

export function usePatientForm() {
  const value = useContext(PatientFormContext);
  if (!value) throw new Error("usePatientForm precisa de PatientFormProvider.");
  return value;
}

/** Id do campo: `<baseId>-nome-do-campo`, o mesmo padrão em todo o formulário. */
export function fieldId(baseId: string, name: string) {
  return `${baseId}-${name.replaceAll("_", "-")}`;
}

/** Id, mensagem de erro e atributos de acessibilidade de um campo. */
export function useFieldA11y(name: FieldName) {
  const { form, baseId } = usePatientForm();
  const id = fieldId(baseId, name);
  const message = form.formState.errors[name as keyof PatientFormData]?.message;
  const error = typeof message === "string" ? message : undefined;
  return {
    id,
    error,
    inputProps: {
      id,
      "aria-describedby": error ? `${id}-error` : undefined,
      "aria-invalid": Boolean(error),
    },
  };
}

export function FormField({
  label,
  error,
  id,
  className = "",
  children,
}: {
  label: string;
  error?: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-xs font-semibold text-foreground/80">
        {label}
      </label>
      {children}
      {error && (
        <span id={id ? `${id}-error` : undefined} className="mt-0.5 text-xs font-normal text-destructive" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function TextField({
  name,
  label,
  placeholder,
  type = "text",
  mask,
  list,
  className,
  children,
}: {
  name: FieldName;
  label: string;
  placeholder?: string;
  type?: "text" | "email" | "date";
  mask?: PatientFieldMask;
  list?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const { form, today } = usePatientForm();
  const { id, error, inputProps } = useFieldA11y(name);

  return (
    <FormField label={label} error={error} id={id} className={className}>
      <input
        {...inputProps}
        type={type}
        placeholder={placeholder}
        max={type === "date" ? today : undefined}
        list={list}
        {...form.register(name)}
        className={fieldControlClass}
        onChange={
          mask
            ? (event) =>
                form.setValue(
                  name,
                  applyPatientMask(mask, event.target.value) as FieldPathValue<PatientFormData, typeof name>,
                  { shouldDirty: true, shouldValidate: true },
                )
            : undefined
        }
      />
      {children}
    </FormField>
  );
}

export function SelectField({
  name,
  label,
  options,
}: {
  name: FieldName;
  label: string;
  options: ReadonlyArray<readonly [string, string]>;
}) {
  const { form } = usePatientForm();
  const { id, error, inputProps } = useFieldA11y(name);

  return (
    <FormField label={label} error={error} id={id}>
      <select {...inputProps} {...form.register(name)} className={fieldControlClass}>
        {options.map(([value, optionLabel]) => (
          <option key={value} value={value}>
            {optionLabel}
          </option>
        ))}
      </select>
    </FormField>
  );
}

export function SectionTitle({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "danger" }) {
  return (
    <div className="border-b border-border/60 pb-1.5">
      <h3 className={`text-sm font-bold ${tone === "danger" ? "text-destructive/90" : "text-foreground/90"}`}>
        {children}
      </h3>
    </div>
  );
}

export function FieldRow({ columns = 2, children }: { columns?: 2 | 3; children: React.ReactNode }) {
  return <div className={`grid gap-3 ${columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>{children}</div>;
}
