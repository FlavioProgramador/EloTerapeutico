/**
 * Regras de plano na tela. Quem decide é a API (403 com código `PLAN_*`);
 * aqui só se escolhe o que mostrar e para onde levar a pessoa.
 */

export type PlanFeature =
  | "agenda"
  | "patients"
  | "clinical_records"
  | "financial"
  | "documents"
  | "forms"
  | "reports"
  | "ai"
  | "storage";

export interface PlanRestriction {
  code: string;
  message: string;
  feature: PlanFeature | null;
}

/** `subject` abre a frase: "O Financeiro não faz parte do seu plano". */
const FEATURES: Record<PlanFeature, { subject: string; title: string }> = {
  agenda: { subject: "A Agenda", title: "A Agenda não faz parte do seu plano" },
  patients: { subject: "Pacientes", title: "Limite de pacientes atingido" },
  clinical_records: { subject: "O Prontuário", title: "O Prontuário não faz parte do seu plano" },
  financial: { subject: "O Financeiro", title: "O Financeiro não faz parte do seu plano" },
  documents: { subject: "O módulo Documentos", title: "Documentos não fazem parte do seu plano" },
  forms: { subject: "O módulo Formulários", title: "Formulários não fazem parte do seu plano" },
  reports: { subject: "O módulo Relatórios", title: "Relatórios não fazem parte do seu plano" },
  ai: { subject: "A assistente Lia", title: "A Lia não faz parte do seu plano" },
  storage: { subject: "O armazenamento", title: "Armazenamento do plano cheio" },
};

const RESTRICTION_CODES = new Set([
  "PLAN_FEATURE_REQUIRED",
  "PLAN_PATIENT_LIMIT_REACHED",
  "PLAN_STORAGE_LIMIT_REACHED",
  "CLINIC_SUBSCRIPTION_INACTIVE",
]);

const MODULE_BY_PATH: Array<[string, PlanFeature]> = [
  ["/dashboard/financeiro", "financial"],
  ["/dashboard/formularios", "forms"],
  ["/dashboard/documentos", "documents"],
  ["/dashboard/agenda", "agenda"],
  ["/dashboard/records", "clinical_records"],
];

export function asPlanFeature(value: unknown): PlanFeature | null {
  return typeof value === "string" && Object.hasOwn(FEATURES, value) ? (value as PlanFeature) : null;
}

/** Lê a recusa de plano de uma resposta da API; `null` quando o 403 é de outra coisa. */
export function planRestrictionFrom(status: number | undefined, payload: unknown): PlanRestriction | null {
  if (status !== 403 || !payload || typeof payload !== "object") return null;
  const error = (payload as { error?: { code?: unknown; message?: unknown; details?: unknown } }).error;
  if (typeof error?.code !== "string" || !RESTRICTION_CODES.has(error.code)) return null;
  const details = error.details as { feature?: unknown } | null | undefined;
  return {
    code: error.code,
    message: typeof error.message === "string" ? error.message : "",
    feature: asPlanFeature(details?.feature),
  };
}

export function restrictionTitle(restriction: Pick<PlanRestriction, "code" | "feature">): string {
  if (restriction.code === "CLINIC_SUBSCRIPTION_INACTIVE") return "A assinatura da clínica não está ativa";
  return restriction.feature ? FEATURES[restriction.feature].title : "Recurso disponível em outro plano";
}

export function featureSubject(feature: PlanFeature): string {
  return FEATURES[feature].subject;
}

export function upgradePath(feature: PlanFeature | null): string {
  return feature ? `/billing/upgrade?recurso=${feature}` : "/billing/upgrade";
}

export function moduleForPath(pathname: string): PlanFeature | null {
  const match = MODULE_BY_PATH.find(([path]) => pathname === path || pathname.startsWith(`${path}/`));
  return match ? match[1] : null;
}

const RESTRICTION_EVENT = "elo:plan-restriction";

/** O cliente HTTP avisa; quem estiver na tela mostra o convite para o upgrade. */
export function announcePlanRestriction(restriction: PlanRestriction): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<PlanRestriction>(RESTRICTION_EVENT, { detail: restriction }));
}

export function onPlanRestriction(listener: (restriction: PlanRestriction) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<PlanRestriction>).detail);
  window.addEventListener(RESTRICTION_EVENT, handle);
  return () => window.removeEventListener(RESTRICTION_EVENT, handle);
}
