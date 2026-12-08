import type { Plan, PlanPrice } from "@/features/billing/types";

/** Regras de exibição dos planos vindos de `billing/plans/` (o backend valida preço e limites). */

const featureLabels: Record<keyof Plan["features"], string> = {
  agenda: "Agenda integrada",
  patients: "Cadastro de pacientes",
  clinical_records: "Prontuário clínico",
  financial: "Financeiro",
  documents: "Documentos",
  forms: "Formulários",
  reports: "Relatórios",
  ai: "Recursos de IA revisáveis",
  telemedicine: "Teleatendimento",
};

export const PLAN_ORDER = ["essencial", "profissional", "premium"];
export const FEATURED_PLAN = "profissional";

export function currency(value: string, currencyCode = "BRL") {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: currencyCode }).format(Number(value));
}

export function planFeatures(plan: Plan): string[] {
  const enabled = Object.entries(plan.features)
    .filter(([, active]) => active)
    .map(([key]) => featureLabels[key as keyof Plan["features"]])
    .filter(Boolean);
  const limits = plan.max_patients ? [`Até ${plan.max_patients} pacientes`] : ["Pacientes ilimitados"];
  return [...enabled, ...limits].slice(0, 6);
}

export function preferredPrice(plan: Plan): PlanPrice | undefined {
  return (
    plan.prices.find(
      (price) => price.available && price.billing_interval === "MONTHLY" && price.billing_model === "RECURRING",
    ) || plan.prices.find((price) => price.available)
  );
}

function selectionParams(plan: Plan, price: PlanPrice, mode: "trial" | "paid") {
  return new URLSearchParams({
    plan: plan.slug,
    plan_price_slug: price.slug,
    billing_cycle: price.billing_interval,
    payment_mode: price.billing_model,
    mode,
  });
}

export function trialHref(plan: Plan, price: PlanPrice) {
  const params = selectionParams(plan, price, "trial");
  params.set("next", "/onboarding");
  return `/register?${params.toString()}`;
}

export function checkoutHref(plan: Plan, price: PlanPrice) {
  const params = selectionParams(plan, price, "paid");
  const checkout = `/checkout?${params.toString()}`;
  params.set("next", checkout);
  return `/register?${params.toString()}`;
}

export function intervalSuffix(price: PlanPrice) {
  return price.billing_interval === "YEARLY" ? "/ano" : "/mês";
}
