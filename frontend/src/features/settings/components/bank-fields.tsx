"use client";

import * as React from "react";

import { ChipGroup } from "@/components/ui/form-kit";
import { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";
import { isValidCpfOrCnpj, maskCpfCnpj, onlyDigits } from "@/lib/masks";

import type { FieldErrors } from "../field-errors";
import type { BankAccountType, PaymentDetails, PixKeyType } from "../types";
import { Field } from "./settings-ui";

const PIX_TYPES: Array<{ value: Exclude<PixKeyType, "">; label: string; placeholder: string }> = [
  { value: "cpf", label: "CPF", placeholder: "000.000.000-00" },
  { value: "cnpj", label: "CNPJ", placeholder: "00.000.000/0000-00" },
  { value: "email", label: "E-mail", placeholder: "financeiro@consultorio.com.br" },
  { value: "phone", label: "Telefone", placeholder: "(11) 91234-5678" },
  { value: "random", label: "Aleatória", placeholder: "00000000-0000-0000-0000-000000000000" },
];

export function validateBank(values: PaymentDetails): FieldErrors {
  const next: FieldErrors = {};
  if (values.pix_key && !values.pix_key_type) next.pix_key_type = "Escolha o tipo da chave.";
  if (values.pix_key_type === "cpf" && values.pix_key && onlyDigits(values.pix_key).length !== 11) next.pix_key = "CPF inválido.";
  if (values.pix_key_type === "cnpj" && values.pix_key && onlyDigits(values.pix_key).length !== 14) next.pix_key = "CNPJ inválido.";
  if (values.bank_code && !/^\d{3}$/.test(values.bank_code)) next.bank_code = "3 dígitos, por exemplo 001.";
  if (values.bank_account && (!values.bank_code || !values.bank_agency)) next.bank_agency = "Informe banco e agência junto com a conta.";
  if (values.account_holder_document && !isValidCpfOrCnpj(values.account_holder_document)) next.account_holder_document = "CPF ou CNPJ inválido.";
  return next;
}

/** Campos de PIX e conta bancária. */
export function BankFields({
  form,
  set,
  errors,
  instructionsLabel = "Instruções para o paciente",
}: {
  form: PaymentDetails;
  set: <K extends keyof PaymentDetails>(key: K, value: PaymentDetails[K]) => void;
  errors: FieldErrors;
  instructionsLabel?: string;
}) {
  const pixType = PIX_TYPES.find((item) => item.value === form.pix_key_type);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="grid content-start gap-4">
        <h3 className="text-sm font-semibold text-foreground">PIX</h3>
        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium text-foreground">Tipo da chave</span>
          <ChipGroup<Exclude<PixKeyType, "">>
            label="Tipo da chave PIX"
            value={form.pix_key_type as Exclude<PixKeyType, "">}
            onChange={(value) => {
              set("pix_key_type", value);
              set("pix_key", "");
            }}
            options={PIX_TYPES.map(({ value, label }) => ({ value, label }))}
          />
          {errors.pix_key_type ? <span className="text-xs font-medium text-danger">⚠ {errors.pix_key_type}</span> : null}
        </div>
        <Field label="Chave PIX" error={errors.pix_key}>
          {(props) => (
            <input
              {...props}
              autoComplete="off"
              spellCheck={false}
              className={fieldControlClass}
              placeholder={pixType?.placeholder ?? "Escolha o tipo da chave"}
              value={form.pix_key}
              onChange={(e) => {
                if (!form.pix_key_type) set("pix_key_type", "cpf");
                const raw = e.target.value;
                const type = form.pix_key_type || "cpf";
                set("pix_key", type === "cpf" || type === "cnpj" ? maskCpfCnpj(raw) : raw);
              }}
            />
          )}
        </Field>
        <Field label={instructionsLabel} error={errors.payment_instructions}>
          {(props) => (
            <textarea
              {...props}
              rows={3}
              maxLength={1000}
              className={fieldTextareaClass}
              value={form.payment_instructions}
              onChange={(e) => set("payment_instructions", e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="grid content-start gap-4">
        <h3 className="text-sm font-semibold text-foreground">Conta bancária</h3>
        <div className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
          <Field label="Banco" hint="Código" error={errors.bank_code}>
            {(props) => (
              <input {...props} inputMode="numeric" autoComplete="off" maxLength={3} placeholder="001" className={fieldControlClass} value={form.bank_code} onChange={(e) => set("bank_code", onlyDigits(e.target.value).slice(0, 3))} />
            )}
          </Field>
          <Field label="Nome do banco" error={errors.bank_name}>
            {(props) => (
              <input {...props} autoComplete="off" maxLength={80} className={fieldControlClass} value={form.bank_name} onChange={(e) => set("bank_name", e.target.value)} />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Agência" error={errors.bank_agency}>
            {(props) => (
              <input {...props} autoComplete="off" maxLength={7} placeholder="1234-5" className={fieldControlClass} value={form.bank_agency} onChange={(e) => set("bank_agency", e.target.value.replace(/[^\dXx-]/g, ""))} />
            )}
          </Field>
          <Field label="Conta" error={errors.bank_account}>
            {(props) => (
              <input {...props} autoComplete="off" maxLength={16} placeholder="12345-6" className={fieldControlClass} value={form.bank_account} onChange={(e) => set("bank_account", e.target.value.replace(/[^\dXx-]/g, ""))} />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <Field label="Titular" error={errors.account_holder_name}>
            {(props) => (
              <input {...props} autoComplete="off" maxLength={160} className={fieldControlClass} value={form.account_holder_name} onChange={(e) => set("account_holder_name", e.target.value)} />
            )}
          </Field>
          <Field label="Tipo" error={errors.bank_account_type}>
            {(props) => (
              <select {...props} className={fieldSelectClass} value={form.bank_account_type} onChange={(e) => set("bank_account_type", e.target.value as BankAccountType)}>
                <option value="">—</option>
                <option value="checking">Corrente</option>
                <option value="savings">Poupança</option>
                <option value="payment">Pagamento</option>
              </select>
            )}
          </Field>
        </div>
        <Field label="CPF ou CNPJ do titular" error={errors.account_holder_document}>
          {(props) => (
            <input {...props} inputMode="numeric" autoComplete="off" className={fieldControlClass} value={form.account_holder_document} onChange={(e) => set("account_holder_document", maskCpfCnpj(e.target.value))} />
          )}
        </Field>
      </div>
    </div>
  );
}
