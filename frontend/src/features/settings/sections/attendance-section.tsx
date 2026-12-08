"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarClock, Laptop, ListChecks, MapPin, Shuffle, Video } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { BareCurrencyInput } from "@/components/ui/currency-input";
import { ChoiceCards, SwitchRow } from "@/components/ui/form-kit";
import { useOrganization } from "@/contexts/organization";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { parseMoney, toApiMoney, toInputMoney } from "@/lib/money";

import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { settingsService } from "../settings.service";
import type { SessionModality } from "../types";
import {
  settingsKeys,
  useOrganizationAttendance,
  usePracticeSettings,
  useSettingsProfile,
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
          Seu papel não permite alterar valores e multas. Peça ao responsável financeiro do consultório.
        </ReadOnlyNotice>
      ) : null}
      <SessionDefaultsCard canFinance={canFinance} />
      <PoliciesCard canFinance={canFinance} />
      {canOrgSettings ? <TelemedicineCard /> : null}
      {canOrgSettings ? <WaitlistAutoOfferCard /> : null}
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

/* ── Lista de espera (organização) ───────────────────────────────────────── */

function WaitlistAutoOfferCard() {
  const { activeOrganization } = useOrganization();
  const organizationId = activeOrganization?.id;
  const query = useOrganizationAttendance(organizationId, true);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (enabled: boolean) =>
      settingsService.updateOrganizationSettings(organizationId as string, { auto_offer_waitlist: enabled }),
    onSuccess: (data) => {
      client.setQueryData(settingsKeys.organization(organizationId), data);
      toast.success(
        data.auto_offer_waitlist ? "Oferta automática ligada." : "Oferta automática desligada.",
      );
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível alterar a lista de espera.")),
  });

  if (!organizationId) return null;
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return <SectionError message="Não foi possível carregar a lista de espera." onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  return (
    <SettingsCard
      title="Lista de espera"
      description="Quando uma sessão é cancelada, o horário pode ir direto para quem está esperando vaga."
    >
      <SwitchRow
        checked={data.auto_offer_waitlist}
        onChange={(checked) => {
          if (mutation.isPending) return;
          mutation.mutate(checked);
        }}
        title="Oferecer a vaga automaticamente"
        description="Todos que combinam com o dia, o período, o profissional e a modalidade recebem o link por e-mail; quem confirmar primeiro fica com a sessão. Cancelamentos com menos de 2 horas de antecedência não são oferecidos."
      />
      <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
        <ListChecks className="size-4 shrink-0" aria-hidden="true" />
        <span>
          Quem não tem e-mail no cadastro continua com você: a equipe recebe um aviso para oferecer à mão.{" "}
          <Link href="/dashboard/agenda/lista-de-espera" className="font-medium text-primary hover:underline">
            Ver lista de espera
          </Link>
        </span>
      </p>
    </SettingsCard>
  );
}
