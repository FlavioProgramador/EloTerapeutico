/** Regras puras dos repasses, sem rede nem tela. */

export type PayoutTarget = "default" | "service_type" | "insurance" | "patient";

export interface RuleScope {
  therapist: number | null;
  patient: number | null;
  insurance: number | null;
  service_type: number | null;
}

export function ruleTarget(rule: RuleScope): PayoutTarget {
  if (rule.patient) return "patient";
  if (rule.insurance) return "insurance";
  if (rule.service_type) return "service_type";
  return "default";
}

const WEIGHT: Record<PayoutTarget, number> = { patient: 0, insurance: 1, service_type: 2, default: 3 };

/** Ordem em que as regras valem: a mais específica primeiro. */
export function compareRules(a: RuleScope, b: RuleScope): number {
  return WEIGHT[ruleTarget(a)] - WEIGHT[ruleTarget(b)] || Number(!a.therapist) - Number(!b.therapist);
}

/** "2026-12" + 1 = "2027-01". */
export function shiftMonth(month: string, delta: number): string {
  const [year, number] = month.split("-").map(Number);
  const index = year * 12 + (number - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Dia 10 do mês seguinte ao das sessões; se já passou, hoje. */
export function defaultDueDate(month: string, today: string): string {
  const due = `${shiftMonth(month, 1)}-10`;
  return due < today ? today : due;
}

/** Percentual digitado ("33,5") para a API ("33.50"); nulo se não for de 0 a 100. */
export function parsePercent(text: string): string | null {
  const clean = text.trim().replace("%", "").trim();
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean.replace(",", "."));
  return value <= 100 ? value.toFixed(2) : null;
}

/** "50.00" vira "50%"; "33.50", "33,5%". */
export function formatPercent(value: string): string {
  return `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}
