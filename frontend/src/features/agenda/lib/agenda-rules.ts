/**
 * Regras puras da Agenda (sem React e sem imports com "@/"), para serem
 * testadas direto pelo `node --test`.
 */

import { toDateInput } from "./calendar.mjs";

export type RecurrenceFrequency = "weekly" | "biweekly" | "monthly" | "custom";

/** Dia da semana no padrão do backend: 0 = segunda ... 6 = domingo. */
export function backendWeekday(date: Date) {
  return (date.getDay() + 6) % 7;
}

export const BACKEND_WEEKDAYS = [
  { value: 0, short: "Seg", long: "Segunda-feira" },
  { value: 1, short: "Ter", long: "Terça-feira" },
  { value: 2, short: "Qua", long: "Quarta-feira" },
  { value: 3, short: "Qui", long: "Quinta-feira" },
  { value: 4, short: "Sex", long: "Sexta-feira" },
  { value: 5, short: "Sáb", long: "Sábado" },
  { value: 6, short: "Dom", long: "Domingo" },
] as const;

function addMonthsClamped(date: Date, months: number) {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1, date.getHours(), date.getMinutes());
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(date.getDate(), lastDay));
  return target;
}

function dayDiff(a: Date, b: Date) {
  const left = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const right = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((left - right) / 86_400_000);
}

/**
 * Prévia das datas de uma série, com a mesma regra do backend
 * (`recurrence_dates`): a primeira sessão entra sempre; "custom" percorre os
 * dias escolhidos, a cada N semanas.
 */
export function recurrencePreview({
  start,
  frequency,
  interval = 1,
  weekdays = [],
  count,
  endsOn,
  limit = 365,
}: {
  start: Date;
  frequency: RecurrenceFrequency;
  interval?: number;
  weekdays?: number[];
  count?: number;
  endsOn?: string;
  limit?: number;
}): Date[] {
  if (Number.isNaN(start.getTime())) return [];
  const every = Math.max(1, Math.floor(interval || 1));
  const max = Math.min(count && count > 0 ? count : limit, limit);
  const end = endsOn ? new Date(`${endsOn}T23:59:59`) : null;
  const days = [...new Set(weekdays)].filter((day) => day >= 0 && day <= 6);
  const custom = frequency === "custom" && days.length > 0;
  const anchor = new Date(start);
  anchor.setDate(anchor.getDate() - backendWeekday(anchor));

  const dates: Date[] = [];
  let current = new Date(start);
  let steps = 0;
  while (dates.length < max && steps < 366 * 5) {
    steps += 1;
    if (end && current > end) break;
    let include = !custom || days.includes(backendWeekday(current));
    if (include && custom && every > 1) {
      include = Math.floor(dayDiff(current, anchor) / 7) % every === 0;
    }
    if (include) dates.push(new Date(current));

    if (frequency === "monthly") {
      current = addMonthsClamped(current, every);
    } else if (frequency === "biweekly") {
      current = new Date(current);
      current.setDate(current.getDate() + 14 * every);
    } else if (custom) {
      current = new Date(current);
      current.setDate(current.getDate() + 1);
    } else {
      current = new Date(current);
      current.setDate(current.getDate() + 7 * every);
    }
  }
  return dates;
}

interface ListedAppointment {
  status: string;
  end_time: string;
}

/** O que aparece no calendário depois de aplicar "ocultar passadas" e "canceladas". */
export function visibleAppointments<T extends ListedAppointment>(
  items: T[],
  {
    hidePast,
    showCancelled,
    statusFilter,
    now = new Date(),
  }: { hidePast: boolean; showCancelled: boolean; statusFilter?: string; now?: Date },
) {
  return items.filter((item) => {
    if (!showCancelled && item.status === "cancelled" && statusFilter !== "cancelled") return false;
    if (hidePast && new Date(item.end_time) < now) return false;
    return true;
  });
}

/** Horas exibidas nas visões de dia e semana: [início, fim). */
export function visibleHours(startHour: number, endHour: number) {
  const start = Math.min(Math.max(Math.floor(startHour), 0), 23);
  const end = Math.min(Math.max(Math.floor(endHour), start + 1), 24);
  return Array.from({ length: end - start }, (_, index) => start + index);
}

/** Rótulos dos dias na ordem escolhida (0 = começa no domingo, 1 = na segunda). */
export function orderedWeekdayLabels(weekStartsOn: 0 | 1) {
  const labels = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  return weekStartsOn === 1 ? [...labels.slice(1), labels[0]] : labels;
}

/** Duração legível de uma antecedência em minutos (ex.: 1440 → "24 horas"). */
export function leadTimeLabel(minutes: number) {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? "24 horas" : `${days} dias`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hora" : `${hours} horas`;
  }
  return `${minutes} minutos`;
}

/**
 * Hora "HH:MM" de um instante no relógio deste navegador. A grade e o
 * formulário da agenda leem e gravam nesse relógio, então os horários livres
 * também são mostrados nele: o chip e o campo "Horário" sempre batem.
 */
export function localClock(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Data e hora de um instante para preencher os campos de um formulário, no mesmo relógio. */
export function dateTimeInputs(iso: string) {
  return { date: toDateInput(iso), time: localClock(iso) };
}
