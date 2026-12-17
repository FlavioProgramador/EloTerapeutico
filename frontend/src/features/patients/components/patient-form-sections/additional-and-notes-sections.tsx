"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

import { fieldTextareaClass } from "@/lib/form-styles";

import { FieldRow, FormField, SectionTitle, SelectField, TextField, useFieldA11y, usePatientForm } from "./fields";
import {
  ATTENDANCE_TYPE_OPTIONS,
  FREQUENCY_OPTIONS,
  GENDER_OPTIONS,
  MODALITY_OPTIONS,
  PATIENT_MARITAL_OPTIONS,
} from "./options";

const NOTES_LIMIT = 2000;

/** Campos menos usados, recolhidos por padrão. */
export function AdditionalFieldsSection() {
  const [open, setOpen] = useState(false);

  return (
    <div className="pt-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 py-1 text-xs font-semibold text-muted-foreground transition hover:text-foreground"
      >
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        <span>{open ? "Ocultar campos adicionais" : "Mostrar campos adicionais"}</span>
      </button>

      {open && (
        <div className="mt-3 grid gap-4 space-y-2 rounded-xl border border-border/50 bg-secondary/5 p-4 animate-in fade-in duration-200">
          <FieldRow>
            <SelectField name="gender" label="Gênero" options={GENDER_OPTIONS} />
            <SelectField name="marital_status" label="Estado Civil do Paciente" options={PATIENT_MARITAL_OPTIONS} />
          </FieldRow>

          <FieldRow>
            <SelectField name="attendance_type" label="Tipo de Atendimento" options={ATTENDANCE_TYPE_OPTIONS} />
            <SelectField name="modality" label="Modalidade" options={MODALITY_OPTIONS} />
          </FieldRow>

          <FieldRow>
            <SelectField name="planned_frequency" label="Frequência" options={FREQUENCY_OPTIONS} />
            <TextField name="tags" label="Etiquetas (separadas por vírgula)" placeholder="Ex: TCC, Ansiedade" />
          </FieldRow>

          <TextField name="referral_source" label="Origem / Indicação" placeholder="Ex: Google, Recomendação médica" />
        </div>
      )}
    </div>
  );
}

export function NotesSection() {
  const { form } = usePatientForm();
  const { id, error, inputProps } = useFieldA11y("notes");
  const notes = form.watch("notes") || "";

  return (
    <div className="space-y-4">
      <SectionTitle>Observações</SectionTitle>

      <FormField label="Observações" error={error} id={id}>
        <textarea
          {...inputProps}
          placeholder="Observações sobre o paciente..."
          {...form.register("notes")}
          className={fieldTextareaClass}
        />
        <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
          <span>Informações clínicas devem ser registradas no prontuário.</span>
          <span>
            {notes.length}/{NOTES_LIMIT}
          </span>
        </div>
      </FormField>

      <label className="mt-4 flex cursor-pointer select-none items-start gap-2 text-xs text-foreground/95">
        <input
          type="checkbox"
          {...form.register("consent_terms_accepted")}
          className="mt-0.5 rounded border-border text-primary focus:ring-primary/20"
        />
        <span>Confirmo que os consentimentos necessários foram coletados.</span>
      </label>
    </div>
  );
}
