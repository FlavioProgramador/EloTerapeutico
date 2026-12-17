import type { BillingInterval, Payment, Plan, PlanPrice } from "../types";

export type BillingMode = "plans" | "subscription" | "payments" | "pending" | "success" | "upgrade";

/** O que está carregando: um plano (checkout), uma ação da assinatura, um teste ou uma fatura. */
export type BillingAction =
  | number
  | "cancel"
  | "schedule"
  | "resume"
  | `trial-${number}`
  | `payment-${number}`
  | null;

export type PaymentFilter = "ALL" | "PENDING" | "PAID" | "OVERDUE" | "REFUNDED";

export const PAYMENT_FILTERS: Array<[PaymentFilter, string]> = [
  ["ALL", "Todas"],
  ["PENDING", "Pendentes"],
  ["PAID", "Pagas"],
  ["OVERDUE", "Vencidas"],
  ["REFUNDED", "Estornadas"],
];

export const statusLabel: Record<string, string> = {
  TRIALING: "Teste gratuito",
  PENDING: "Pendente",
  ACTIVE: "Ativa",
  PAST_DUE: "Em atraso",
  SUSPENDED: "Suspensa",
  CANCELED: "Cancelada",
  EXPIRED: "Expirada",
  AUTHORIZED: "Autorizado",
  CONFIRMED: "Confirmado",
  RECEIVED: "Recebido",
  OVERDUE: "Vencido",
  REFUNDED: "Estornado",
  PARTIALLY_REFUNDED: "Estorno parcial",
  REFUND_IN_PROGRESS: "Estorno em andamento",
  CHARGEBACK: "Chargeback",
  CHARGEBACK_DISPUTE: "Chargeback em disputa",
  FAILED: "Falhou",
  RESTORED: "Restaurado",
  AWAITING_RISK_ANALYSIS: "Em análise",
};

export const featureLabels: Record<keyof Plan["features"], string> = {
  agenda: "Agenda",
  patients: "Pacientes",
  clinical_records: "Prontuário",
  financial: "Financeiro",
  documents: "Documentos",
  forms: "Formulários",
  reports: "Relatórios",
  ai: "IA",
  telemedicine: "Teleatendimento",
};

export function formatBillingDate(value?: string | null) {
  if (!value) return "—";
  const normalized = value.length === 10 ? `${value}T00:00:00` : value;
  return new Intl.DateTimeFormat("pt-BR").format(new Date(normalized));
}

export function extractBillingError(error: unknown) {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { data?: { detail?: string } } }).response;
    return response?.data?.detail || "Não foi possível concluir a operação.";
  }
  return "Não foi possível concluir a operação.";
}

export function paymentMatchesFilter(payment: Payment, filter: PaymentFilter) {
  if (filter === "ALL") return true;
  if (filter === "PAID") return ["CONFIRMED", "RECEIVED"].includes(payment.status);
  if (filter === "PENDING") return ["PENDING", "AUTHORIZED", "AWAITING_RISK_ANALYSIS"].includes(payment.status);
  if (filter === "OVERDUE") return payment.status === "OVERDUE";
  return ["REFUNDED", "PARTIALLY_REFUNDED", "REFUND_IN_PROGRESS"].includes(payment.status);
}

export function registerPath(plan: Plan, interval: BillingInterval, mode: "TRIAL" | "PAID") {
  const query = new URLSearchParams({ plan: plan.slug, billing_cycle: interval, mode });
  return `/register?${query}`;
}

export function preferredPrice(plan: Plan, interval: BillingInterval): PlanPrice | undefined {
  const prices = plan.prices.filter((price) => price.available && price.billing_interval === interval);
  if (interval === "YEARLY") {
    return (
      prices.find((price) => price.billing_model === "INSTALLMENT") ||
      prices.find((price) => price.billing_model === "ONE_TIME") ||
      prices[0]
    );
  }
  return prices.find((price) => price.billing_model === "RECURRING") || prices[0];
}

export function paymentMethodLabel(billingType: string) {
  return billingType === "UNDEFINED" ? "Forma não informada" : billingType.replace("CREDIT_CARD", "Cartão");
}
