"use client";

import { useMemo, useState } from "react";
import { UserRound } from "lucide-react";

import { BareCurrencyInput } from "@/components/ui/currency-input";
import { fieldControlClass } from "@/lib/form-styles";

import { InsuranceOptions } from "../insurance-options";
import { formatMoney } from "../patient-form-formatters";
import { FormField, SectionTitle, SelectField, TextField, useFieldA11y, usePatientForm } from "./fields";
import { PAYER_OPTIONS, REMINDER_RECIPIENT_OPTIONS } from "./options";

type Professional = { id: number | string; full_name: string };

export function AttendanceSection({
  professionals,
  ownOnly,
  currentUserName,
}: {
  professionals: Professional[];
  /** Quem só vê os próprios pacientes fica como responsável e não troca. */
  ownOnly: boolean;
  currentUserName?: string;
}) {
  const { form, baseId } = usePatientForm();
  const payerType = form.watch("payer_type");

  return (
    <div className="space-y-4">
      <SectionTitle>Atendimento</SectionTitle>

      <SelectField name="payer_type" label="Convênio" options={PAYER_OPTIONS} />

      {payerType === "insurance" && (
        <TextField
          name="insurance_name"
          label="Nome do convênio *"
          placeholder="Nome do convênio"
          list={`${baseId}-insurances`}
        >
          <InsuranceOptions id={`${baseId}-insurances`} />
        </TextField>
      )}

      <SessionValueField />

      <SelectField
        name="reminder_recipient"
        label="Destinatário dos Lembretes via WhatsApp"
        options={REMINDER_RECIPIENT_OPTIONS}
      />

      <ResponsibleProfessionalField
        professionals={professionals}
        ownOnly={ownOnly}
        currentUserName={currentUserName}
      />
    </div>
  );
}

function SessionValueField() {
  const { form } = usePatientForm();
  const { id, error, inputProps } = useFieldA11y("session_value");

  return (
    <FormField label="Valor do Atendimento (R$)" error={error} id={id}>
      <BareCurrencyInput
        {...inputProps}
        type="text"
        placeholder="0,00"
        {...form.register("session_value")}
        className={fieldControlClass}
        onChange={(event) =>
          form.setValue("session_value", formatMoney(event.target.value), {
            shouldDirty: true,
            shouldValidate: true,
          })
        }
      />
    </FormField>
  );
}

function ResponsibleProfessionalField({
  professionals,
  ownOnly,
  currentUserName,
}: {
  professionals: Professional[];
  ownOnly: boolean;
  currentUserName?: string;
}) {
  const { form } = usePatientForm();
  const [adding, setAdding] = useState(false);
  const therapist = form.watch("therapist");
  const error = form.formState.errors.therapist?.message;

  const therapistName = useMemo(() => {
    const selected = therapist ? professionals.find((p) => String(p.id) === String(therapist)) : null;
    if (selected) return selected.full_name;
    if (ownOnly && currentUserName) return currentUserName;
    return "";
  }, [currentUserName, ownOnly, professionals, therapist]);

  return (
    <div className="space-y-2">
      <span className="text-xs font-semibold text-foreground/80">Profissionais Responsáveis</span>
      {therapist || ownOnly ? (
        <div className="flex items-center justify-between rounded-lg border border-border/80 bg-secondary/15 p-3">
          <div className="flex items-center gap-3">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {therapistName ? therapistName.charAt(0).toUpperCase() : "?"}
            </div>
            <div>
              <div className="text-xs font-bold text-foreground">{therapistName || "Carregando..."}</div>
              <div className="text-xs text-muted-foreground">Profissional responsável</div>
            </div>
          </div>
          {!ownOnly && (
            <button
              type="button"
              onClick={() => {
                form.setValue("therapist", "", { shouldDirty: true });
                setAdding(true);
              }}
              className="text-xs font-medium text-destructive hover:underline"
            >
              Remover
            </button>
          )}
        </div>
      ) : adding ? (
        <div className="flex items-center gap-2">
          <select
            value={therapist || ""}
            onChange={(event) => {
              form.setValue("therapist", event.target.value, { shouldDirty: true, shouldValidate: true });
              setAdding(false);
            }}
            className={fieldControlClass}
          >
            <option value="">Selecione um profissional...</option>
            {professionals.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.full_name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="px-2 text-xs text-muted-foreground hover:underline"
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground/60">Nenhum profissional atribuído.</p>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-secondary/20 px-3 py-1.5 text-xs font-semibold text-foreground/80 transition hover:bg-secondary/40"
          >
            <UserRound className="h-3.5 w-3.5 text-muted-foreground/80" /> Adicionar
          </button>
        </div>
      )}
      {error && <span className="mt-0.5 block text-xs text-destructive">{error}</span>}
    </div>
  );
}
