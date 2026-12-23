import { CalendarRange } from "lucide-react";

import { cn } from "@/lib/utils";
import { BACKEND_WEEKDAYS, leadTimeLabel } from "../../lib/agenda-rules";
import { Field, SectionLabel, Toggle, fieldClass } from "../agenda-ui";
import type {
  AppointmentFormSetter,
  AppointmentFormState,
} from "./appointment-form.types";
import { effectiveWeekdays } from "./appointment-form.utils";

interface AppointmentOptionsSectionProps {
  form: AppointmentFormState;
  setForm: AppointmentFormSetter;
  patientOptedOut: boolean;
  reminderMinutes: number;
  recurrenceDates: Date[];
  recurrenceError: string | null;
}

const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });

function intervalUnit(frequency: AppointmentFormState["frequency"], interval: number) {
  if (frequency === "monthly") return interval === 1 ? "mês" : "meses";
  return interval === 1 ? "semana" : "semanas";
}

export function AppointmentOptionsSection({
  form,
  setForm,
  patientOptedOut,
  reminderMinutes,
  recurrenceDates,
  recurrenceError,
}: AppointmentOptionsSectionProps) {
  const firstWeekday = effectiveWeekdays({ ...form, weekdays: [] })[0];
  const interval = Number(form.interval || 1);
  const preview = recurrenceDates.slice(0, 6);

  return (
    <section className="space-y-3">
      <SectionLabel>Opções</SectionLabel>
      <Toggle
        checked={form.reminder && !patientOptedOut}
        disabled={patientOptedOut}
        onChange={(value) =>
          setForm((current) => ({ ...current, reminder: value }))
        }
        label="Enviar lembrete automático via WhatsApp"
        description={
          patientOptedOut
            ? "Este paciente pediu para não receber lembretes. Altere na lista de pacientes, se ele mudar de ideia."
            : `Entra na fila de lembretes ${leadTimeLabel(reminderMinutes)} antes de cada sessão.`
        }
      />
      <Toggle
        checked={form.recurring}
        onChange={(value) =>
          setForm((current) => ({ ...current, recurring: value }))
        }
        label="Consulta recorrente"
        description="Cria sessões repetidas e permite editar ou cancelar só uma, as seguintes ou todas."
      />
      {form.recurring && (
        <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Frequência">
              <select
                value={form.frequency}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    frequency: event.target
                      .value as AppointmentFormState["frequency"],
                  }))
                }
                className={fieldClass}
              >
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quinzenal</option>
                <option value="monthly">Mensal</option>
                <option value="custom">Dias da semana</option>
              </select>
            </Field>
            {form.frequency !== "biweekly" ? (
              <Field label="Repetir a cada">
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    inputMode="numeric"
                    value={form.interval}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, interval: event.target.value }))
                    }
                    className={cn(fieldClass, "w-20")}
                    aria-label="Intervalo"
                  />
                  <span className="text-sm text-muted-foreground">
                    {intervalUnit(form.frequency, interval)}
                  </span>
                </div>
              </Field>
            ) : (
              <div />
            )}
          </div>

          {form.frequency === "custom" && (
            <div className="space-y-1.5">
              <span className="text-[13px] font-medium">Dias</span>
              <div role="group" aria-label="Dias da semana da série" className="flex flex-wrap gap-1.5">
                {BACKEND_WEEKDAYS.map((day) => {
                  const locked = day.value === firstWeekday;
                  const on = locked || form.weekdays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={on}
                      aria-label={day.long}
                      title={locked ? "Dia da primeira sessão" : day.long}
                      disabled={locked}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          weekdays: current.weekdays.includes(day.value)
                            ? current.weekdays.filter((item) => item !== day.value)
                            : [...current.weekdays, day.value],
                        }))
                      }
                      className={cn(
                        "h-8 min-w-11 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-default",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card hover:bg-secondary",
                      )}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="text-[13px] font-medium">Término</span>
            <div className="grid gap-2">
              <label
                className={cn(
                  "flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm",
                  form.endMode === "count" ? "border-primary/50" : "border-border",
                )}
              >
                <input
                  type="radio"
                  name="recurrence-end"
                  checked={form.endMode === "count"}
                  onChange={() => setForm((current) => ({ ...current, endMode: "count" }))}
                />
                Após
                <input
                  type="number"
                  min={2}
                  max={365}
                  inputMode="numeric"
                  aria-label="Quantidade de sessões"
                  value={form.occurrences}
                  onFocus={() => setForm((current) => ({ ...current, endMode: "count" }))}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, occurrences: event.target.value }))
                  }
                  className="h-8 w-16 rounded-md border border-border bg-background px-2 text-sm"
                />
                sessões
              </label>
              <label
                className={cn(
                  "flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm",
                  form.endMode === "date" ? "border-primary/50" : "border-border",
                )}
              >
                <input
                  type="radio"
                  name="recurrence-end"
                  checked={form.endMode === "date"}
                  onChange={() => setForm((current) => ({ ...current, endMode: "date" }))}
                />
                Em
                <input
                  type="date"
                  aria-label="Data de término"
                  value={form.endsOn}
                  min={form.date}
                  onFocus={() => setForm((current) => ({ ...current, endMode: "date" }))}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, endsOn: event.target.value, endMode: "date" }))
                  }
                  className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm"
                />
              </label>
            </div>
          </div>

          <Field label="Se alguma data da série estiver ocupada ou fora do expediente">
            <select
              value={form.conflictStrategy}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  conflictStrategy: event.target
                    .value as AppointmentFormState["conflictStrategy"],
                }))
              }
              className={fieldClass}
            >
              <option value="error">Não criar a série e avisar a data</option>
              <option value="skip">Pular só essas datas</option>
            </select>
          </Field>

          <div className="rounded-lg border border-border bg-card px-3 py-2.5" aria-live="polite">
            {recurrenceError ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {recurrenceError}
              </p>
            ) : (
              <>
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  <CalendarRange aria-hidden="true" className="size-3.5 text-primary" />
                  {recurrenceDates.length}{" "}
                  {recurrenceDates.length === 1 ? "sessão" : "sessões"} na série
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {preview.map((date) => dateLabel.format(date)).join(" · ")}
                  {recurrenceDates.length > preview.length
                    ? ` · e mais ${recurrenceDates.length - preview.length}`
                    : ""}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
