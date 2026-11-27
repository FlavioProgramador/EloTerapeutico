"use client";

import * as React from "react";
import { Building2 } from "lucide-react";
import { toast } from "sonner";

import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { isValidCep, isValidCpfOrCnpj, isValidEmail, isValidPhone, maskCep, maskCpfCnpj, maskPhone } from "@/lib/masks";

import { ImagePicker } from "../components/image-picker";
import { Field, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import type { AddressValue } from "../types";
import { useLogoMutations, usePracticeSettings, useSettingsProfile, useUpdatePracticeSettings } from "../use-settings";

export const BRAZIL_TIMEZONES: Array<[string, string]> = [
  ["America/Sao_Paulo", "Brasília (SP, RJ, MG, Sul, GO, DF, BA, NE)"],
  ["America/Manaus", "Amazonas (Manaus)"],
  ["America/Cuiaba", "Mato Grosso (Cuiabá)"],
  ["America/Campo_Grande", "Mato Grosso do Sul (Campo Grande)"],
  ["America/Porto_Velho", "Rondônia (Porto Velho)"],
  ["America/Boa_Vista", "Roraima (Boa Vista)"],
  ["America/Rio_Branco", "Acre (Rio Branco)"],
  ["America/Belem", "Pará e Amapá (Belém)"],
  ["America/Fortaleza", "Ceará, RN, PB e PI (Fortaleza)"],
  ["America/Recife", "Pernambuco (Recife)"],
  ["America/Maceio", "Alagoas e Sergipe (Maceió)"],
  ["America/Bahia", "Bahia (Salvador)"],
  ["America/Araguaina", "Tocantins (Araguaína)"],
  ["America/Noronha", "Fernando de Noronha"],
];

const STATES = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

type PracticeForm = {
  clinic_name: string;
  trade_name: string;
  document: string;
  email: string;
  phone: string;
  timezone: string;
  address: Required<AddressValue>;
};

const emptyAddress: Required<AddressValue> = {
  zip_code: "",
  street: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  state: "",
};

export function logoUrl(version: string) {
  return `/api/backend/auth/settings/logo/?v=${encodeURIComponent(version)}`;
}

export function PracticeSection() {
  const query = usePracticeSettings();
  const profile = useSettingsProfile();
  const update = useUpdatePracticeSettings();
  const logo = useLogoMutations();
  const [errors, setErrors] = React.useState<FieldErrors>({});

  const source = React.useMemo<PracticeForm | undefined>(
    () =>
      query.data && {
        clinic_name: query.data.clinic_name ?? "",
        trade_name: query.data.trade_name,
        document: query.data.document ? maskCpfCnpj(query.data.document) : "",
        email: query.data.email,
        phone: query.data.phone ? maskPhone(query.data.phone) : "",
        timezone: query.data.timezone,
        address: { ...emptyAddress, ...query.data.address },
      },
    [query.data],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("practice", dirty);

  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data || !form) {
    return <SectionError message="Não foi possível carregar os dados do consultório." onRetry={() => void query.refetch()} />;
  }
  const practice = query.data;
  const managesOrganization = profile.data?.capabilities.manage_organization ?? false;

  const setAddress = (key: keyof AddressValue, value: string) => set("address", { ...form.address, [key]: value });

  function validate(values: PracticeForm): FieldErrors {
    const next: FieldErrors = {};
    if (!values.clinic_name.trim()) next.clinic_name = "Informe o nome do consultório.";
    if (values.document && !isValidCpfOrCnpj(values.document)) next.document = "CPF ou CNPJ inválido.";
    if (values.email && !isValidEmail(values.email)) next.email = "E-mail inválido.";
    if (values.phone && !isValidPhone(values.phone)) next.phone = "Use DDD e número, por exemplo (11) 3456-7890.";
    if (values.address.zip_code && !isValidCep(values.address.zip_code)) next.zip_code = "CEP deve ter 8 dígitos.";
    return next;
  }

  async function save() {
    if (!form) return;
    const local = validate(form);
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return;
    }
    try {
      await update.mutateAsync({
        clinic_name: form.clinic_name.trim(),
        trade_name: form.trade_name.trim(),
        document: form.document,
        email: form.email.trim(),
        phone: form.phone,
        timezone: form.timezone,
        address: form.address,
      });
      setErrors({});
      toast.success("Dados do consultório salvos.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar o consultório."));
    }
  }

  const timezoneKnown = BRAZIL_TIMEZONES.some(([value]) => value === form.timezone);
  return (
    <div className="space-y-5">
      <SettingsCard title="Logo" description="Vai no cabeçalho de documentos, recibos e PDFs gerados pelo Elo.">
        <ImagePicker
          shape="rounded"
          src={practice.has_logo ? logoUrl(practice.logo_version) : null}
          alt="Logo do consultório"
          fallback={<Building2 className="size-7 text-muted-foreground" aria-hidden="true" />}
          title="Logo do consultório"
          hint="PNG com fundo transparente fica melhor. JPG, PNG ou WebP, até 2 MB."
          uploading={logo.upload.isPending}
          removing={logo.remove.isPending}
          onUpload={(file) => logo.upload.mutateAsync(file)}
          onRemove={() => logo.remove.mutateAsync()}
          removeTitle="Remover a logo do consultório?"
        />
      </SettingsCard>

      <SettingsCard
        title="Identificação"
        description={
          managesOrganization
            ? "Aparece em documentos e mensagens. Salvar aqui também atualiza o nome da organização no seletor."
            : "Aparece nos seus documentos e mensagens."
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome do consultório" required error={errors.clinic_name}>
            {(props) => (
              <input {...props} className={fieldControlClass} maxLength={160} placeholder="Espaço Bem-Estar" value={form.clinic_name} onChange={(e) => set("clinic_name", e.target.value)} />
            )}
          </Field>
          <Field label="Razão social ou nome do titular" optional error={errors.trade_name}>
            {(props) => (
              <input {...props} className={fieldControlClass} maxLength={160} value={form.trade_name} onChange={(e) => set("trade_name", e.target.value)} />
            )}
          </Field>
          <Field label="CPF ou CNPJ" optional hint="Sai nos recibos emitidos pelo consultório." error={errors.document}>
            {(props) => (
              <input
                {...props}
                inputMode="numeric"
                className={fieldControlClass}
                placeholder="000.000.000-00"
                value={form.document}
                onChange={(e) => set("document", maskCpfCnpj(e.target.value))}
              />
            )}
          </Field>
          <Field label="Fuso horário" hint="Usado em horários de sessões, lembretes e documentos." error={errors.timezone}>
            {(props) => (
              <select {...props} className={fieldSelectClass} value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
                {BRAZIL_TIMEZONES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                {!timezoneKnown ? <option value={form.timezone}>{form.timezone}</option> : null}
              </select>
            )}
          </Field>
          <Field label="E-mail do consultório" optional error={errors.email}>
            {(props) => (
              <input {...props} type="email" autoComplete="email" className={fieldControlClass} value={form.email} onChange={(e) => set("email", e.target.value)} />
            )}
          </Field>
          <Field label="Telefone do consultório" optional error={errors.phone}>
            {(props) => (
              <input
                {...props}
                type="tel"
                inputMode="tel"
                className={fieldControlClass}
                placeholder="(11) 3456-7890"
                value={form.phone}
                onChange={(e) => set("phone", maskPhone(e.target.value))}
              />
            )}
          </Field>
        </div>
      </SettingsCard>

      <SettingsCard title="Endereço" description="Endereço de atendimento presencial, mostrado em documentos e confirmações.">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="CEP" optional className="sm:col-span-2" error={errors.zip_code ?? errors.address}>
            {(props) => (
              <input
                {...props}
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder="00000-000"
                className={fieldControlClass}
                value={form.address.zip_code}
                onChange={(e) => setAddress("zip_code", maskCep(e.target.value))}
              />
            )}
          </Field>
          <Field label="Rua" optional className="sm:col-span-4">
            {(props) => (
              <input {...props} autoComplete="address-line1" maxLength={120} className={fieldControlClass} value={form.address.street} onChange={(e) => setAddress("street", e.target.value)} />
            )}
          </Field>
          <Field label="Número" optional className="sm:col-span-2">
            {(props) => (
              <input {...props} maxLength={20} className={fieldControlClass} value={form.address.number} onChange={(e) => setAddress("number", e.target.value)} />
            )}
          </Field>
          <Field label="Complemento" optional className="sm:col-span-4">
            {(props) => (
              <input {...props} autoComplete="address-line2" maxLength={120} placeholder="Sala 12" className={fieldControlClass} value={form.address.complement} onChange={(e) => setAddress("complement", e.target.value)} />
            )}
          </Field>
          <Field label="Bairro" optional className="sm:col-span-2">
            {(props) => (
              <input {...props} maxLength={120} className={fieldControlClass} value={form.address.district} onChange={(e) => setAddress("district", e.target.value)} />
            )}
          </Field>
          <Field label="Cidade" optional className="sm:col-span-3">
            {(props) => (
              <input {...props} autoComplete="address-level2" maxLength={120} className={fieldControlClass} value={form.address.city} onChange={(e) => setAddress("city", e.target.value)} />
            )}
          </Field>
          <Field label="UF" optional className="sm:col-span-1">
            {(props) => (
              <select {...props} className={fieldSelectClass} value={form.address.state} onChange={(e) => setAddress("state", e.target.value)}>
                <option value="">—</option>
                {STATES.map((state) => (
                  <option key={state} value={state}>
                    {state}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </SettingsCard>
      <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} label="Salvar consultório" />
    </div>
  );
}
