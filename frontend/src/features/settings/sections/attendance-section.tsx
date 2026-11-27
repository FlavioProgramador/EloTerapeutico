"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarClock, Laptop, MapPin, ShieldCheck, Shuffle, Video } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { BareCurrencyInput } from "@/components/ui/currency-input";
import { ChipGroup, ChoiceCards, SwitchRow } from "@/components/ui/form-kit";
import { useOrganization } from "@/contexts/organization";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";
import { isValidCpfOrCnpj, maskCpfCnpj, onlyDigits } from "@/lib/masks";
import { parseMoney, toApiMoney, toInputMoney } from "@/lib/money";

import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { settingsService } from "../settings.service";
import type { BankAccountType, PaymentDetails, PixKeyType, SessionModality } from "../types";
import {
  settingsKeys,
  useOrganizationAttendance,
  usePaymentDetails,
  usePracticeSettings,
  useSettingsProfile,
  useUpdatePaymentDetails,
  useUpdatePracticeSettings,
  useUpdateSettingsProfile,
} from "../use-settings";

const MAX_SESSION_VALUE = 999_999.99;

export function AttendanceSection() {
  const profile = useSettingsProfile();
  if (profile.isLoading) return <SectionSkeleton />;
  if (profile.isError || !profile.data) {
    return <SectionError message="Não foi possível carregar as configurações de atendimento." onRetry={() => void profile.refetch()} />;
  }
  const { manage_finances: canFinance, manage_organization_settings: canOrgSettings } = profile.data.capabilities;
  return (
    <div className="space-y-5">
      {!canFinance ? (
        <ReadOnlyNotice>
          Seu papel não permite alterar valores, multas e dados de recebimento. Peça ao responsável financeiro do consultório.
        </ReadOnlyNotice>
      ) : null}
      <SessionDefaultsCard canFinance={canFinance} />
      <PoliciesCard canFinance={canFinance} />
      {canFinance ? <PaymentCard /> : null}
      {canOrgSettings ? <TelemedicineCard /> : null}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-border px-5 py-4 text-sm text-muted-foreground">
        <CalendarClock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">Duração e intervalo das sessões, expediente e horários livres ficam na Agenda.</span>
        <Link href="/dashboard/agenda" className="font-medium text-primary hover:underline">
          Abrir a Agenda
        </Link>
      </div>
    </div>
  );
}

/* ── Valor e modalidade ──────────────────────────────────────────────────── */

type SessionForm = { default_session_value: string; default_modality: SessionModality };

function SessionDefaultsCard({ canFinance }: { canFinance: boolean }) {
  const profile = useSettingsProfile();
  const update = useUpdateSettingsProfile();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const source = React.useMemo<SessionForm | undefined>(
    () =>
      profile.data && {
        default_session_value: toInputMoney(profile.data.default_session_value),
        default_modality: profile.data.default_modality,
      },
    [profile.data],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("attendance-session", dirty);
  if (!form) return null;

  async function save() {
    if (!form || !source) return;
    const value = parseMoney(form.default_session_value) ?? 0;
    if (value < 0 || value > MAX_SESSION_VALUE) {
      setErrors({ default_session_value: "Informe um valor entre R$ 0,00 e R$ 999.999,99." });
      return;
    }
    const payload: Record<string, string> = {};
    if (form.default_modality !== source.default_modality) payload.default_modality = form.default_modality;
    if (canFinance && form.default_session_value !== source.default_session_value) {
      payload.default_session_value = toApiMoney(form.default_session_value) || "0.00";
    }
    try {
      await update.mutateAsync(payload);
      setErrors({});
      toast.success("Padrões de atendimento salvos.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  return (
    <SettingsCard
      title="Sessão padrão"
      description="Preenchidos automaticamente ao agendar. Você pode mudar em cada sessão ou por paciente."
    >
      <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <Field
          label="Valor padrão da sessão"
          hint={canFinance ? "Usado em novas cobranças quando o paciente não tem valor próprio." : "Somente leitura para o seu papel."}
          error={errors.default_session_value}
        >
          {(props) => (
            <BareCurrencyInput
              {...props}
              className={fieldControlClass}
              disabled={!canFinance}
              value={form.default_session_value}
              onChange={(event) => set("default_session_value", event.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium text-foreground">Modalidade padrão</span>
          <ChoiceCards<SessionModality>
            label="Modalidade padrão"
            value={form.default_modality}
            onChange={(value) => set("default_modality", value)}
            options={[
              { value: "in_person", title: "Presencial", description: "No consultório", icon: <MapPin className="size-4" />, tone: "bg-primary/10 text-primary" },
              { value: "online", title: "Online", description: "Teleconsulta", icon: <Laptop className="size-4" />, tone: "bg-info-soft text-info" },
              { value: "hybrid", title: "Híbrida", description: "Alterna os dois", icon: <Shuffle className="size-4" />, tone: "bg-success-soft text-success" },
            ]}
          />
        </div>
      </div>
      <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} />
    </SettingsCard>
  );
}

/* ── Políticas de falta e cancelamento ───────────────────────────────────── */

type PoliciesForm = {
  cancellation_notice_hours: number;
  cancellation_policy: string;
  charge_late_cancellation: boolean;
  late_cancellation_fee_percent: number;
  no_show_policy: string;
  charge_no_show: boolean;
  no_show_fee_percent: number;
};

const FINANCIAL_POLICY_KEYS: Array<keyof PoliciesForm> = [
  "charge_late_cancellation",
  "late_cancellation_fee_percent",
  "charge_no_show",
  "no_show_fee_percent",
];

function PoliciesCard({ canFinance }: { canFinance: boolean }) {
  const practice = usePracticeSettings();
  const update = useUpdatePracticeSettings();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const source = React.useMemo<PoliciesForm | undefined>(
    () =>
      practice.data && {
        cancellation_notice_hours: practice.data.cancellation_notice_hours,
        cancellation_policy: practice.data.cancellation_policy,
        charge_late_cancellation: practice.data.charge_late_cancellation,
        late_cancellation_fee_percent: practice.data.late_cancellation_fee_percent,
        no_show_policy: practice.data.no_show_policy,
        charge_no_show: practice.data.charge_no_show,
        no_show_fee_percent: practice.data.no_show_fee_percent,
      },
    [practice.data],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("attendance-policies", dirty);

  if (practice.isLoading) return <SectionSkeleton />;
  if (practice.isError || !form || !source) {
    return <SectionError message="Não foi possível carregar as políticas." onRetry={() => void practice.refetch()} />;
  }

  function validate(values: PoliciesForm): FieldErrors {
    const next: FieldErrors = {};
    if (!Number.isInteger(values.cancellation_notice_hours) || values.cancellation_notice_hours < 0 || values.cancellation_notice_hours > 720) {
      next.cancellation_notice_hours = "Use de 0 a 720 horas.";
    }
    for (const key of ["late_cancellation_fee_percent", "no_show_fee_percent"] as const) {
      if (!Number.isInteger(values[key]) || values[key] < 0 || values[key] > 100) next[key] = "Use de 0% a 100%.";
    }
    if (values.cancellation_policy.length > 2000) next.cancellation_policy = "Até 2.000 caracteres.";
    if (values.no_show_policy.length > 2000) next.no_show_policy = "Até 2.000 caracteres.";
    return next;
  }

  async function save() {
    if (!form || !source) return;
    const local = validate(form);
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return;
    }
    const payload: Partial<PoliciesForm> = {};
    for (const key of Object.keys(form) as Array<keyof PoliciesForm>) {
      if (form[key] === source[key]) continue;
      if (!canFinance && FINANCIAL_POLICY_KEYS.includes(key)) continue;
      (payload as Record<string, unknown>)[key] = form[key];
    }
    try {
      await update.mutateAsync(payload);
      setErrors({});
      toast.success("Políticas salvas.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar as políticas."));
    }
  }

  const percent = (key: "late_cancellation_fee_percent" | "no_show_fee_percent", label: string) => (
    <Field label={label} error={errors[key]} className="sm:max-w-48">
      {(props) => (
        <span className="relative block">
          <input
            {...props}
            type="number"
            min={0}
            max={100}
            step={5}
            disabled={!canFinance}
            className={`${fieldControlClass} pr-9`}
            value={Number.isNaN(form[key]) ? "" : form[key]}
            onChange={(e) => set(key, e.target.value === "" ? Number.NaN : Number(e.target.value))}
          />
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
        </span>
      )}
    </Field>
  );

  return (
    <SettingsCard
      title="Faltas e cancelamentos"
      description="Regras combinadas com o paciente. O texto pode ir no contrato terapêutico e nas mensagens de confirmação."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <h3 className="text-sm font-semibold text-foreground">Cancelamento</h3>
          <Field label="Antecedência mínima para cancelar sem custo" hint="Em horas. Depois disso, o cancelamento conta como tardio." error={errors.cancellation_notice_hours}>
            {(props) => (
              <span className="relative block sm:max-w-48">
                <input
                  {...props}
                  type="number"
                  min={0}
                  max={720}
                  className={`${fieldControlClass} pr-10`}
                  value={Number.isNaN(form.cancellation_notice_hours) ? "" : form.cancellation_notice_hours}
                  onChange={(e) => set("cancellation_notice_hours", e.target.value === "" ? Number.NaN : Number(e.target.value))}
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">h</span>
              </span>
            )}
          </Field>
          <SwitchRow
            checked={form.charge_late_cancellation}
            onChange={(checked) => canFinance && set("charge_late_cancellation", checked)}
            title="Cobrar cancelamento tardio"
            description={canFinance ? "Gera cobrança quando o aviso vem depois do prazo." : "Somente leitura para o seu papel."}
          />
          {form.charge_late_cancellation ? percent("late_cancellation_fee_percent", "Percentual do valor da sessão") : null}
          <Field label="Política de cancelamento" optional error={errors.cancellation_policy} hint={`${form.cancellation_policy.length}/2000`}>
            {(props) => (
              <textarea
                {...props}
                rows={4}
                className={fieldTextareaClass}
                placeholder="Cancelamentos com menos de 24 horas de antecedência são cobrados integralmente."
                value={form.cancellation_policy}
                onChange={(e) => set("cancellation_policy", e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid content-start gap-4">
          <h3 className="text-sm font-semibold text-foreground">Falta sem aviso</h3>
          <SwitchRow
            checked={form.charge_no_show}
            onChange={(checked) => canFinance && set("charge_no_show", checked)}
            title="Cobrar falta sem aviso"
            description={canFinance ? "Gera cobrança quando a sessão é marcada como falta." : "Somente leitura para o seu papel."}
          />
          {form.charge_no_show ? percent("no_show_fee_percent", "Percentual do valor da sessão") : null}
          <Field label="Política de faltas" optional error={errors.no_show_policy} hint={`${form.no_show_policy.length}/2000`}>
            {(props) => (
              <textarea
                {...props}
                rows={4}
                className={fieldTextareaClass}
                placeholder="Faltas sem aviso prévio são cobradas como sessão realizada."
                value={form.no_show_policy}
                onChange={(e) => set("no_show_policy", e.target.value)}
              />
            )}
          </Field>
        </div>
      </div>
      <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} label="Salvar políticas" />
    </SettingsCard>
  );
}

/* ── Recebimentos (PIX e banco) ──────────────────────────────────────────── */

const PIX_TYPES: Array<{ value: Exclude<PixKeyType, "">; label: string; placeholder: string }> = [
  { value: "cpf", label: "CPF", placeholder: "000.000.000-00" },
  { value: "cnpj", label: "CNPJ", placeholder: "00.000.000/0000-00" },
  { value: "email", label: "E-mail", placeholder: "financeiro@consultorio.com.br" },
  { value: "phone", label: "Telefone", placeholder: "(11) 91234-5678" },
  { value: "random", label: "Aleatória", placeholder: "00000000-0000-0000-0000-000000000000" },
];

function PaymentCard() {
  const query = usePaymentDetails(true);
  const update = useUpdatePaymentDetails();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const source = query.data;
  const { form, update: set, dirty, discard } = useFormState<PaymentDetails>(source);
  useReportDirty("attendance-payment", dirty);

  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !form) {
    return <SectionError message="Não foi possível carregar os dados de recebimento." onRetry={() => void query.refetch()} />;
  }

  function validate(values: PaymentDetails): FieldErrors {
    const next: FieldErrors = {};
    if (values.pix_key && !values.pix_key_type) next.pix_key_type = "Escolha o tipo da chave.";
    if (values.pix_key_type === "cpf" && values.pix_key && onlyDigits(values.pix_key).length !== 11) next.pix_key = "CPF inválido.";
    if (values.pix_key_type === "cnpj" && values.pix_key && onlyDigits(values.pix_key).length !== 14) next.pix_key = "CNPJ inválido.";
    if (values.bank_code && !/^\d{3}$/.test(values.bank_code)) next.bank_code = "3 dígitos, por exemplo 001.";
    if (values.bank_account && (!values.bank_code || !values.bank_agency)) next.bank_agency = "Informe banco e agência junto com a conta.";
    if (values.account_holder_document && !isValidCpfOrCnpj(values.account_holder_document)) next.account_holder_document = "CPF ou CNPJ inválido.";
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
      await update.mutateAsync(form);
      setErrors({});
      toast.success("Dados de recebimento salvos.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar os dados de recebimento."));
    }
  }

  const pixType = PIX_TYPES.find((item) => item.value === form.pix_key_type);
  return (
    <SettingsCard
      title="Recebimentos"
      description="Chave PIX e conta onde os pacientes pagam. Preencha só o que usar. Ficam criptografadas e só quem cuida do financeiro vê."
      action={
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success">
          <ShieldCheck className="size-3.5" aria-hidden="true" /> Criptografado
        </span>
      }
    >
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
          <Field label="Instruções para o paciente" hint="Ex.: envie o comprovante pelo WhatsApp do consultório." error={errors.payment_instructions}>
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
      <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} label="Salvar recebimentos" />
    </SettingsCard>
  );
}

/* ── Teleconsulta (organização) ──────────────────────────────────────────── */

function TelemedicineCard() {
  const { activeOrganization } = useOrganization();
  const organizationId = activeOrganization?.id;
  const query = useOrganizationAttendance(organizationId, true);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (allow: boolean) => settingsService.updateOrganizationSettings(organizationId as string, { allow_telemedicine: allow }),
    onSuccess: (data) => {
      client.setQueryData(settingsKeys.organization(organizationId), data);
      toast.success(data.allow_telemedicine ? "Teleconsulta ativada." : "Teleconsulta desativada.");
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível alterar a teleconsulta.")),
  });

  if (!organizationId) return null;
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return <SectionError message="Não foi possível carregar a teleconsulta." onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  return (
    <SettingsCard
      title="Teleconsulta"
      description="Sessões por vídeo dentro do Elo, com link temporário, consentimento do paciente e sem gravação."
      action={
        <span
          className={
            data.telemedicine_available
              ? "inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success"
              : "rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-muted-foreground"
          }
        >
          {data.telemedicine_available ? "Disponível no seu plano" : "Indisponível"}
        </span>
      }
    >
      <SwitchRow
        checked={data.allow_telemedicine}
        onChange={(checked) => {
          if (!data.telemedicine_available || mutation.isPending) return;
          mutation.mutate(checked);
        }}
        title="Permitir sessões online pelo Elo"
        description={
          data.telemedicine_available
            ? "Vale para toda a equipe desta organização."
            : data.telemedicine_unavailable_reason || "O plano atual não inclui teleconsulta."
        }
      />
      {!data.telemedicine_available ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Video className="size-4" aria-hidden="true" />
          <Link href="/dashboard/assinatura" className="font-medium text-primary hover:underline">
            Ver planos com teleconsulta
          </Link>
        </p>
      ) : null}
    </SettingsCard>
  );
}
