"use client";

import { AlertTriangle } from "lucide-react";

import { FieldRow, SectionTitle, SelectField, TextField } from "./fields";
import { FINANCIAL_MARITAL_OPTIONS } from "./options";

const PHONE_PLACEHOLDER = "(11) 99999-9999 ou +55 21 99999-9999";

export function EmergencyContactSection() {
  return (
    <div className="mt-6 space-y-4 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4">
      <div className="flex items-center gap-1.5 text-xs font-bold text-amber-500">
        <AlertTriangle className="h-4 w-4" />
        <span>Contato de Emergência</span>
      </div>

      <FieldRow>
        <TextField
          name="emergency_contact_name"
          label="Nome do Contato"
          placeholder="Nome do contato de emergência"
        />
        <TextField
          name="emergency_contact_phone"
          label="Telefone de Emergência"
          placeholder={PHONE_PLACEHOLDER}
          mask="phone"
        />
      </FieldRow>
    </div>
  );
}

/** Exibida só para pacientes menores de 18 anos. */
export function GuardianSection() {
  return (
    <div className="space-y-4">
      <SectionTitle tone="danger">Responsável Legal (Paciente Menor)</SectionTitle>

      <FieldRow>
        <TextField name="guardian_name" label="Nome *" placeholder="Nome do responsável legal" />
        <TextField name="guardian_cpf" label="CPF *" placeholder="000.000.000-00" mask="cpf" />
      </FieldRow>

      <FieldRow>
        <TextField name="guardian_phone" label="Telefone *" placeholder={PHONE_PLACEHOLDER} mask="phone" />
        <TextField name="guardian_email" label="E-mail *" type="email" placeholder="email@exemplo.com" />
      </FieldRow>

      <TextField name="guardian_relationship" label="Vínculo / Relacionamento" placeholder="Ex: Mãe, Pai, Tutor..." />
    </div>
  );
}

export function FinancialResponsibleSection() {
  return (
    <div className="space-y-4">
      <SectionTitle>Responsável Financeiro</SectionTitle>

      <FieldRow>
        <TextField
          name="financial_responsible_name"
          label="Nome"
          placeholder="Nome do responsável financeiro"
        />
        <TextField name="financial_responsible_cpf" label="CPF" placeholder="000.000.000-00" mask="cpf" />
      </FieldRow>

      <FieldRow>
        <TextField
          name="financial_responsible_phone"
          label="Telefone"
          placeholder={PHONE_PLACEHOLDER}
          mask="phone"
        />
        <TextField
          name="financial_responsible_email"
          label="E-mail"
          type="email"
          placeholder="email@exemplo.com"
        />
      </FieldRow>

      <FieldRow columns={3}>
        <SelectField
          name="financial_responsible_marital_status"
          label="Estado Civil"
          options={FINANCIAL_MARITAL_OPTIONS}
        />
        <TextField name="financial_responsible_naturality" label="Naturalidade" placeholder="Cidade/Estado" />
        <TextField name="financial_responsible_occupation" label="Ocupação" placeholder="Ocupação" />
      </FieldRow>
    </div>
  );
}
