import type { DashboardOverview, OverviewDays } from "./types";

export type MetricId = "done" | "missed" | "income" | "pending";
type MetricKind = "count" | "money" | "snapshot";

export interface MetricDefinition {
  id: MetricId;
  label: string;
  title: string;
  kind: MetricKind;
  /** Quando cair é bom (faltas, saldo em aberto). */
  goodWhenDown: boolean;
  section: "agenda" | "finances";
}

export const METRICS: Record<MetricId, MetricDefinition> = {
  done: { id: "done", label: "Sessões realizadas", title: "Sessões realizadas", kind: "count", goodWhenDown: false, section: "agenda" },
  missed: { id: "missed", label: "Faltas e cancelamentos", title: "Faltas e cancelamentos", kind: "count", goodWhenDown: true, section: "agenda" },
  income: { id: "income", label: "Recebido", title: "Recebido no período", kind: "money", goodWhenDown: false, section: "finances" },
  pending: { id: "pending", label: "A receber", title: "Saldo a receber", kind: "snapshot", goodWhenDown: true, section: "finances" },
};

export function availableMetrics(overview: DashboardOverview): MetricId[] {
  return (Object.keys(METRICS) as MetricId[]).filter(
    (id) => overview[METRICS[id].section] !== null,
  );
}

/** "2026-11-19" → data local, sem o deslocamento de fuso de `new Date(iso)`. */
export function parseDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Valores diários do período anterior + atual, na ordem em que chegam da API. */
function rawDaily(overview: DashboardOverview, metric: MetricId) {
  if (metric === "done" || metric === "missed") {
    const daily = overview.agenda?.daily ?? [];
    return { dates: daily.map((day) => day.date), values: daily.map((day) => day[metric]) };
  }
  const daily = overview.finances?.daily ?? [];
  return { dates: daily.map((day) => day.date), values: daily.map((day) => Number(day[metric]) || 0) };
}

export interface MetricSeries {
  dates: Date[];
  current: number[];
  prior: number[];
  /** Explica o que cada ponto significa, para o subtítulo do gráfico. */
  meaning: string;
}

/**
 * Série pronta para o gráfico: contagens viram soma móvel de 7 dias (como uma
 * média semanal), dinheiro recebido vira acumulado e saldo fica como está.
 * Em 12 meses, um ponto por semana para o traço não ficar serrilhado.
 */
export function seriesFor(overview: DashboardOverview, metric: MetricId): MetricSeries {
  const days = overview.period.days;
  const { dates, values } = rawDaily(overview, metric);
  const kind = METRICS[metric].kind;

  let transformed = values;
  let meaning = "Saldo em aberto em cada dia";
  if (kind === "count" && days > 7) {
    transformed = values.map((_, index) => {
      let sum = 0;
      for (let back = Math.max(0, index - 6); back <= index; back += 1) sum += values[back];
      return sum;
    });
    meaning = "Cada ponto soma os 7 dias anteriores";
  } else if (kind === "count") {
    meaning = "Sessões por dia";
  }

  const split = (list: number[]) => ({ prior: list.slice(0, days), current: list.slice(days) });
  let { prior, current } = split(transformed);
  let currentDates = dates.slice(days).map(parseDay);

  if (kind === "money") {
    const accumulate = (list: number[]) => {
      let total = 0;
      return list.map((value) => (total += value));
    };
    prior = accumulate(split(values).prior);
    current = accumulate(split(values).current);
    meaning = "Valor acumulado desde o início do período";
  }

  if (days > 120) {
    const keep = (_: unknown, index: number, list: unknown[]) => (list.length - 1 - index) % 7 === 0;
    prior = prior.filter(keep);
    current = current.filter(keep);
    currentDates = currentDates.filter(keep);
  }
  return { dates: currentDates, current, prior, meaning };
}

/** Total do período: soma para contagens e dinheiro, último dia para saldo. */
export function periodTotals(overview: DashboardOverview, metric: MetricId) {
  const days = overview.period.days;
  const { values } = rawDaily(overview, metric);
  const prior = values.slice(0, days);
  const current = values.slice(days);
  if (METRICS[metric].kind === "snapshot") {
    return { current: current.at(-1) ?? 0, prior: prior.at(-1) ?? 0 };
  }
  const sum = (list: number[]) => list.reduce((total, value) => total + value, 0);
  return { current: sum(current), prior: sum(prior) };
}

export function relativeChange(current: number, prior: number) {
  if (!prior) return current ? null : 0;
  return (current - prior) / prior;
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function busiestWeekday(overview: DashboardOverview) {
  const daily = overview.agenda?.daily.slice(overview.period.days) ?? [];
  const totals = [0, 0, 0, 0, 0, 0, 0];
  daily.forEach((day) => {
    totals[parseDay(day.date).getDay()] += day.done;
  });
  const max = Math.max(...totals);
  return max > 0 ? WEEKDAYS[totals.indexOf(max)] : null;
}

/* ---------- feriados nacionais (explicam quedas no gráfico) ---------- */

/** Domingo de Páscoa pelo algoritmo gregoriano anônimo. */
function easter(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const FIXED_HOLIDAYS: Array<[month: number, day: number, name: string]> = [
  [1, 1, "Ano-Novo"],
  [4, 21, "Tiradentes"],
  [5, 1, "Dia do Trabalho"],
  [9, 7, "Independência"],
  [10, 12, "N. Sra. Aparecida"],
  [11, 2, "Finados"],
  [11, 15, "Proclamação da República"],
  [11, 20, "Consciência Negra"],
  [12, 25, "Natal"],
];

export function holidaysBetween(start: Date, end: Date) {
  const result: Array<{ date: Date; name: string }> = [];
  for (let year = start.getFullYear(); year <= end.getFullYear(); year += 1) {
    FIXED_HOLIDAYS.forEach(([month, day, name]) => result.push({ date: new Date(year, month - 1, day), name }));
    const goodFriday = easter(year);
    goodFriday.setDate(goodFriday.getDate() - 2);
    result.push({ date: goodFriday, name: "Sexta-feira Santa" });
  }
  return result
    .filter((holiday) => holiday.date >= start && holiday.date <= end)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}

export const PERIOD_OPTIONS: Array<{ days: OverviewDays; label: string; spoken: string }> = [
  { days: 7, label: "7D", spoken: "Nos últimos 7 dias" },
  { days: 30, label: "30D", spoken: "Nos últimos 30 dias" },
  { days: 90, label: "90D", spoken: "Nos últimos 90 dias" },
  { days: 365, label: "12M", spoken: "Nos últimos 12 meses" },
];
