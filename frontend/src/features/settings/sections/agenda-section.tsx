"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ChipGroup, SwitchRow } from "@/components/ui/form-kit";
import { useOrganization } from "@/contexts/organization";
import { canManageSection } from "@/features/organizations/capabilities";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";

import { useClinic, useUpdateClinic } from "../clinic";
import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { BRAZIL_TIMEZONES } from "./brazil";

const GRID_OPTIONS = ["10", "15", "20", "30", "60"] as const;

export function AgendaSection() {
  const { activeMembership } = useOrganization();
  const canManage = canManageSection(activeMembership, "schedule");
  const clinic = useClinic();
  const update = useUpdateClinic();
  const source = React.useMemo(
    () =>
      clinic.data && {
        grid: String(clinic.data.grid_minutes) as (typeof GRID_OPTIONS)[number],
        day_start: clinic.data.day_start,
        day_end: clinic.data.day_end,
        timezone: clinic.data.timezone,
      },
    [clinic.data],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("clinic-agenda", dirty);

  if (clinic.isLoading) return <SectionSkeleton />;
  if (clinic.isError || !clinic.data || !form) {
    return <SectionError message="Não foi possível carregar a agenda da clínica." onRetry={() => void clinic.refetch()} />;
  }
  const data = clinic.data;
  const invalid = !form.day_start || !form.day_end || form.day_end <= form.day_start;

  async function patch(payload: Parameters<typeof update.mutateAsync>[0], message: string) {
    try {
      await update.mutateAsync(payload);
      toast.success(message);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar a agenda."));
    }
  }

  return (
    <div className="space-y-5">
      {!canManage ? <ReadOnlyNotice>Seu papel permite ver a agenda da clínica, mas não alterar.</ReadOnlyNotice> : null}
      <SettingsCard title="Grade de horários" description="Vale para toda a equipe na visão de dia e de semana.">
        <fieldset disabled={!canManage} className="grid gap-5">
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium text-foreground">Intervalo entre os horários</span>
            <ChipGroup<(typeof GRID_OPTIONS)[number]>
              label="Intervalo entre os horários"
              value={form.grid}
              onChange={(value) => canManage && set("grid", value)}
              options={GRID_OPTIONS.map((value) => ({ value, label: value === "60" ? "1 hora" : `${value} min` }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-[10rem_10rem_minmax(0,1fr)]">
            <Field label="Começa às">
              {(props) => <input {...props} type="time" className={fieldControlClass} value={form.day_start} onChange={(e) => set("day_start", e.target.value)} />}
            </Field>
            <Field label="Termina às" error={invalid ? "Deve ser depois do início." : undefined}>
              {(props) => <input {...props} type="time" className={fieldControlClass} value={form.day_end} onChange={(e) => set("day_end", e.target.value)} />}
            </Field>
            <Field label="Fuso horário" hint="Definido pela UF da clínica. Mude só se precisar.">
              {(props) => (
                <select {...props} className={fieldSelectClass} value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
                  {BRAZIL_TIMEZONES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                  {!BRAZIL_TIMEZONES.some(([value]) => value === form.timezone) ? <option>{form.timezone}</option> : null}
                </select>
              )}
            </Field>
          </div>
          <SaveBar
            dirty={dirty}
            saving={update.isPending}
            disabled={invalid || !canManage}
            onSave={() =>
              void patch(
                {
                  grid_minutes: Number(form.grid),
                  day_start: form.day_start,
                  day_end: form.day_end,
                  timezone: form.timezone,
                },
                "Agenda da clínica salva.",
              )
            }
            onDiscard={discard}
          />
        </fieldset>
      </SettingsCard>
      <SettingsCard title="Verificação de conflitos" description="Bloqueios de agenda, como férias, continuam impedindo o agendamento.">
        <SwitchRow
          checked={data.alert_conflicts}
          onChange={(checked) => {
            if (!canManage || update.isPending) return;
            void patch({ alert_conflicts: checked }, checked ? "Alerta de conflitos ligado." : "Alerta de conflitos desligado.");
          }}
          title="Alertar quando duas consultas se sobrepuserem"
          description="Confere profissional, sala e paciente, e pede confirmação antes de salvar. Desligado, salva sem perguntar."
        />
      </SettingsCard>
      <p className="text-sm text-muted-foreground">
        Expediente, duração da sessão e visual são de cada profissional:{" "}
        <Link href="/dashboard/agenda" className="font-medium text-primary hover:underline">
          abrir a Agenda
        </Link>
        .
      </p>
    </div>
  );
}
