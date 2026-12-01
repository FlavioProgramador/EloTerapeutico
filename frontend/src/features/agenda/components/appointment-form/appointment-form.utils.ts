import { toDateInput } from "../../lib/calendar.mjs";
import { backendWeekday, recurrencePreview } from "../../lib/agenda-rules";
import type { CreateAppointmentPayload } from "../../types";
import type { AppointmentFormState } from "./appointment-form.types";

export function createInitialAppointmentForm(
  date: Date,
  time: string,
  userId?: number,
  defaults: { duration?: number; reminder?: boolean } = {},
): AppointmentFormState {
  return {
    patient: "",
    therapist: String(userId || ""),
    date: toDateInput(date),
    time,
    duration: String(defaults.duration || 50),
    modality: "in_person",
    appointmentType: "psychotherapy",
    serviceType: "",
    valueTouched: false,
    room: "",
    sessionValue: "0.00",
    notes: "",
    reminder: defaults.reminder ?? true,
    recurring: false,
    frequency: "weekly",
    interval: "1",
    weekdays: [backendWeekday(date)],
    endMode: "count",
    occurrences: "4",
    endsOn: "",
    conflictStrategy: "error",
  };
}

export function appointmentStart(form: AppointmentFormState) {
  return new Date(`${form.date}T${form.time}:00`);
}

export function calculateAppointmentEndTime(form: AppointmentFormState) {
  const start = appointmentStart(form);
  const duration = Number(form.duration || 50);
  return new Date(start.getTime() + duration * 60_000);
}

/** Dias da série personalizada, sempre incluindo o dia da primeira sessão. */
export function effectiveWeekdays(form: AppointmentFormState) {
  const start = appointmentStart(form);
  const first = Number.isNaN(start.getTime()) ? null : backendWeekday(start);
  const days = new Set(form.weekdays);
  if (first !== null) days.add(first);
  return [...days].sort((a, b) => a - b);
}

export function previewRecurrence(form: AppointmentFormState, limit = 365) {
  if (!form.recurring) return [];
  return recurrencePreview({
    start: appointmentStart(form),
    frequency: form.frequency,
    interval: Number(form.interval || 1),
    weekdays: effectiveWeekdays(form),
    count: form.endMode === "count" ? Number(form.occurrences || 0) : undefined,
    endsOn: form.endMode === "date" ? form.endsOn : undefined,
    limit,
  });
}

/** Problema que impede salvar a série, em linguagem da tela (ou null). */
export function recurrenceProblem(form: AppointmentFormState) {
  if (!form.recurring) return null;
  if (form.endMode === "count") {
    const count = Number(form.occurrences);
    if (!Number.isInteger(count) || count < 2 || count > 365) {
      return "Informe de 2 a 365 sessões.";
    }
  } else {
    if (!form.endsOn) return "Escolha a data de término da série.";
    if (form.endsOn < form.date) return "O término precisa ser depois da primeira sessão.";
    const limit = new Date(`${form.date}T12:00:00`);
    limit.setDate(limit.getDate() + 366);
    if (new Date(`${form.endsOn}T12:00:00`) > limit) return "A série pode durar no máximo um ano.";
  }
  const interval = Number(form.interval);
  if (!Number.isInteger(interval) || interval < 1 || interval > 12) {
    return "O intervalo deve ser de 1 a 12.";
  }
  return null;
}

export function buildAppointmentPayload(
  form: AppointmentFormState,
): CreateAppointmentPayload | null {
  const start = appointmentStart(form);
  if (!form.patient || !form.therapist || Number.isNaN(start.getTime())) {
    return null;
  }

  const end = calculateAppointmentEndTime(form);
  const recurring = form.recurring;
  return {
    patient: Number(form.patient),
    therapist: Number(form.therapist),
    start_time: start.toISOString(),
    end_time: end.toISOString(),
    modality: form.modality,
    appointment_type: form.appointmentType,
    service_type: form.serviceType ? Number(form.serviceType) : undefined,
    room: form.room ? Number(form.room) : null,
    session_value: Number(form.sessionValue || 0).toFixed(2),
    notes: form.notes,
    send_whatsapp_reminder: form.reminder,
    is_recurring: recurring,
    recurrence_frequency: recurring ? form.frequency : undefined,
    // Quinzenal já anda de duas em duas semanas; o intervalo vale para os outros tipos.
    recurrence_interval:
      recurring && form.frequency !== "biweekly" ? Number(form.interval || 1) : undefined,
    recurrence_weekdays:
      recurring && form.frequency === "custom" ? effectiveWeekdays(form) : undefined,
    recurrence_max_occurrences:
      recurring && form.endMode === "count" ? Number(form.occurrences || 4) : undefined,
    recurrence_ends_on:
      recurring && form.endMode === "date" && form.endsOn ? form.endsOn : undefined,
    recurrence_conflict_strategy: recurring ? form.conflictStrategy : undefined,
  };
}

export function appointmentTimeFromSlot(startDatetime: string) {
  const date = new Date(startDatetime);
  return {
    date: toDateInput(date),
    time: date.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }),
  };
}
