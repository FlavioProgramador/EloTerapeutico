"use client";

import { useState } from "react";
import { AlertCircle, Copy, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ChipGroup, FieldHint, FieldLabel, FormSection, SwitchRow } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";
import { useAgendaSettings, useUpdateAgendaSettings } from "../hooks/use-agenda";
import { BACKEND_WEEKDAYS } from "../lib/agenda-rules";
import type { AgendaPreferences, AgendaSettings, AgendaView, WorkingDay } from "../types";

const HOURS = Array.from({ length: 25 }, (_, hour) => hour);
const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}h`;

interface Draft {
  working_hours: WorkingDay[];
  session_duration: string;
  interval_minutes: string;
  minimum_notice_hours: string;
  preferences: AgendaPreferences;
}

function toDraft(settings: AgendaSettings): Draft {
  return {
    working_hours: settings.working_hours.map((day) => ({ ...day })),
    session_duration: String(settings.session_duration),
    interval_minutes: String(settings.interval_minutes),
    minimum_notice_hours: String(settings.minimum_notice_hours),
    preferences: { ...settings.preferences },
  };
}

function validate(draft: Draft) {
  const errors: Record<string, string> = {};
  draft.working_hours.forEach((day) => {
    if (day.is_active && day.start_time >= day.end_time) {
      errors[`day-${day.weekday}`] = "O fim deve ser depois do início.";
    }
  });
  const duration = Number(draft.session_duration);
  if (!Number.isInteger(duration) || duration < 15 || duration > 240) {
    errors.session_duration = "Entre 15 e 240 minutos.";
  }
  const interval = Number(draft.interval_minutes);
  if (!Number.isInteger(interval) || interval < 0 || interval > 180) {
    errors.interval_minutes = "Entre 0 e 180 minutos.";
  }
  const notice = Number(draft.minimum_notice_hours);
  if (!Number.isInteger(notice) || notice < 0 || notice > 720) {
    errors.minimum_notice_hours = "Entre 0 e 720 horas.";
  }
  if (draft.preferences.day_end_hour <= draft.preferences.day_start_hour) {
    errors.hours = "O fim da faixa deve ser depois do início.";
  }
  return errors;
}

export function AgendaPreferencesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useAgendaSettings();
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Preferências da agenda"
      description="Seu expediente, o ritmo das sessões e como o calendário aparece para você."
      className="max-w-4xl"
    >
      {settings.isLoading ? (
        <div aria-busy="true" className="space-y-3 py-2">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-11 animate-pulse rounded-xl bg-secondary" />
          ))}
        </div>
      ) : settings.isError || !settings.data ? (
        <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center text-sm">
          <AlertCircle aria-hidden="true" className="size-6 text-danger" />
          <p>Não foi possível carregar suas preferências.</p>
          <Button size="sm" variant="outline" leftIcon={<RotateCw className="size-3.5" />} onClick={() => settings.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : open ? (
        <PreferencesForm settings={settings.data} onClose={onClose} />
      ) : null}
    </Modal>
  );
}

function PreferencesForm({ settings, onClose }: { settings: AgendaSettings; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings));
  const [tried, setTried] = useState(false);
  const update = useUpdateAgendaSettings();
  const errors = validate(draft);
  const show = (key: string) => (tried ? errors[key] : undefined);

  function setDay(weekday: number, patch: Partial<WorkingDay>) {
    setDraft((current) => ({
      ...current,
      working_hours: current.working_hours.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)),
    }));
  }

  function setPreference<K extends keyof AgendaPreferences>(key: K, value: AgendaPreferences[K]) {
    setDraft((current) => ({ ...current, preferences: { ...current.preferences, [key]: value } }));
  }

  function copyToWeekdays(source: WorkingDay) {
    setDraft((current) => ({
      ...current,
      working_hours: current.working_hours.map((day) =>
        day.is_active ? { ...day, start_time: source.start_time, end_time: source.end_time } : day,
      ),
    }));
  }

  function save() {
    setTried(true);
    if (Object.keys(errors).length) return;
    update.mutate(
      {
        working_hours: draft.working_hours,
        session_duration: Number(draft.session_duration),
        interval_minutes: Number(draft.interval_minutes),
        minimum_notice_hours: Number(draft.minimum_notice_hours),
        preferences: draft.preferences,
      },
      { onSuccess: onClose },
    );
  }

  const activeDays = draft.working_hours.filter((day) => day.is_active).length;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div>
          <FormSection step={1} title="Dias e horários de atendimento">
            {!settings.working_hours_configured ? (
              <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                Você ainda não salvou um expediente. Enquanto isso, os horários livres usam segunda a sexta, das 8h às 18h.
              </p>
            ) : null}
            <ul className="divide-y divide-border rounded-xl border border-border">
              {BACKEND_WEEKDAYS.map(({ value, long }) => {
                const day = draft.working_hours.find((item) => item.weekday === value);
                if (!day) return null;
                const error = show(`day-${value}`);
                return (
                  <li key={value} className="px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <label className="flex w-[7.5rem] shrink-0 cursor-pointer items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={day.is_active}
                          onChange={(event) => setDay(value, { is_active: event.target.checked })}
                          className="size-4 accent-[hsl(var(--primary))]"
                        />
                        <span className={cn(!day.is_active && "text-muted-foreground")}>{long}</span>
                      </label>
                      {day.is_active ? (
                        <>
                          <input
                            type="time"
                            aria-label={`Início em ${long}`}
                            value={day.start_time}
                            onChange={(event) => setDay(value, { start_time: event.target.value })}
                            aria-invalid={Boolean(error)}
                            className="h-9 w-[6.5rem] rounded-lg border border-border bg-card px-2 text-sm aria-[invalid=true]:border-danger"
                          />
                          <span className="text-xs text-muted-foreground">até</span>
                          <input
                            type="time"
                            aria-label={`Fim em ${long}`}
                            value={day.end_time}
                            onChange={(event) => setDay(value, { end_time: event.target.value })}
                            aria-invalid={Boolean(error)}
                            className="h-9 w-[6.5rem] rounded-lg border border-border bg-card px-2 text-sm aria-[invalid=true]:border-danger"
                          />
                          <button
                            type="button"
                            title="Usar este horário nos outros dias de atendimento"
                            aria-label={`Copiar horário de ${long} para os outros dias de atendimento`}
                            onClick={() => copyToWeekdays(day)}
                            className="grid size-8 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                          >
                            <Copy aria-hidden="true" className="size-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">Sem atendimento</span>
                      )}
                    </div>
                    {error ? <FieldHint tone="error">{error}</FieldHint> : null}
                  </li>
                );
              })}
            </ul>
            <FieldHint>
              {activeDays === 0
                ? "Nenhum dia ativo: não haverá horários livres sugeridos."
                : "Pausas como almoço podem ser marcadas com “Bloquear horário”."}
            </FieldHint>
          </FormSection>

          <FormSection step={2} title="Ritmo das sessões">
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <NumberField
                id="pref-duration"
                label="Duração padrão"
                suffix="min"
                value={draft.session_duration}
                onChange={(value) => setDraft((current) => ({ ...current, session_duration: value }))}
                error={show("session_duration")}
              />
              <NumberField
                id="pref-interval"
                label="Intervalo entre sessões"
                suffix="min"
                value={draft.interval_minutes}
                onChange={(value) => setDraft((current) => ({ ...current, interval_minutes: value }))}
                error={show("interval_minutes")}
              />
              <NumberField
                id="pref-notice"
                label="Antecedência mínima"
                suffix="h"
                value={draft.minimum_notice_hours}
                onChange={(value) => setDraft((current) => ({ ...current, minimum_notice_hours: value }))}
                error={show("minimum_notice_hours")}
              />
            </div>
            <FieldHint>Valem para os horários livres sugeridos e para a duração inicial de cada nova sessão.</FieldHint>
          </FormSection>
        </div>

        <div>
          <FormSection step={3} title="Calendário">
            <div className="grid gap-1.5">
              <FieldLabel>Visão ao abrir a agenda</FieldLabel>
              <ChipGroup<AgendaView>
                label="Visão padrão"
                value={draft.preferences.default_view}
                onChange={(value) => setPreference("default_view", value)}
                options={[
                  { value: "day", label: "Dia" },
                  { value: "week", label: "Semana" },
                  { value: "month", label: "Mês" },
                ]}
              />
            </div>
            <div className="grid gap-1.5">
              <FieldLabel>Primeiro dia da semana</FieldLabel>
              <ChipGroup<"0" | "1">
                label="Primeiro dia da semana"
                value={String(draft.preferences.week_starts_on) as "0" | "1"}
                onChange={(value) => setPreference("week_starts_on", Number(value) as 0 | 1)}
                options={[
                  { value: "0", label: "Domingo" },
                  { value: "1", label: "Segunda-feira" },
                ]}
              />
            </div>
            <div className="grid gap-1.5">
              <FieldLabel>Horas visíveis no dia e na semana</FieldLabel>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Primeira hora visível"
                  value={draft.preferences.day_start_hour}
                  onChange={(event) => setPreference("day_start_hour", Number(event.target.value))}
                  className={cn(fieldControlClass, "w-28")}
                >
                  {HOURS.slice(0, 24).map((hour) => (
                    <option key={hour} value={hour}>
                      {hourLabel(hour)}
                    </option>
                  ))}
                </select>
                <span className="text-sm text-muted-foreground">até</span>
                <select
                  aria-label="Última hora visível"
                  value={draft.preferences.day_end_hour}
                  onChange={(event) => setPreference("day_end_hour", Number(event.target.value))}
                  aria-invalid={Boolean(show("hours"))}
                  className={cn(fieldControlClass, "w-28")}
                >
                  {HOURS.slice(1).map((hour) => (
                    <option key={hour} value={hour}>
                      {hourLabel(hour)}
                    </option>
                  ))}
                </select>
              </div>
              {show("hours") ? <FieldHint tone="error">{show("hours")}</FieldHint> : null}
            </div>
            <SwitchRow
              checked={draft.preferences.show_cancelled}
              onChange={(value) => setPreference("show_cancelled", value)}
              title="Mostrar sessões canceladas"
              description="Desligado, elas só aparecem ao filtrar por “Cancelada”."
            />
            <SwitchRow
              checked={draft.preferences.hide_past}
              onChange={(value) => setPreference("hide_past", value)}
              title="Ocultar sessões que já passaram"
              description="Deixa o calendário mais limpo. Também dá para alternar direto na agenda."
            />
            <SwitchRow
              checked={draft.preferences.compact}
              onChange={(value) => setPreference("compact", value)}
              title="Densidade compacta"
              description="Linhas mais baixas para caber mais horas na tela."
            />
          </FormSection>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
        {tried && Object.keys(errors).length ? (
          <span role="alert" className="mr-auto text-xs font-medium text-danger">
            Revise os campos destacados.
          </span>
        ) : null}
        <Button type="button" variant="outline" onClick={onClose} disabled={update.isPending}>
          Cancelar
        </Button>
        <Button type="submit" isLoading={update.isPending}>
          Salvar preferências
        </Button>
      </div>
    </form>
  );
}

function NumberField({
  id,
  label,
  suffix,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  suffix: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          className={cn(fieldControlClass, "pr-10")}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {suffix}
        </span>
      </div>
      {error ? <FieldHint tone="error">{error}</FieldHint> : null}
    </div>
  );
}
