import { sanitizePublicMessage } from "./errors/sanitize-error.ts";

export type AccessSubscriptionStatus =
  | "TRIALING"
  | "PENDING"
  | "ACTIVE"
  | "PAST_DUE"
  | "SUSPENDED"
  | "CANCELED"
  | "EXPIRED";

export interface ApiErrorEnvelope {
  detail?: string;
  non_field_errors?: unknown[];
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export function safeInternalPath(
  candidate: string | null | undefined,
  fallback = "/dashboard",
): string {
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }
  return candidate;
}

export function resolvePostLoginDestination(input: {
  requested: string;
  entitlementAllowed: boolean;
  subscriptionStatus?: AccessSubscriptionStatus | null;
  entitlementRedirect?: string | null;
  onboardingRequired?: boolean;
}): string {
  const requested = safeInternalPath(input.requested);
  const billingDestination =
    requested.startsWith("/checkout") ||
    requested.startsWith("/billing") ||
    requested.startsWith("/planos");

  if (input.entitlementAllowed) {
    if (
      input.onboardingRequired &&
      !billingDestination &&
      !requested.startsWith("/onboarding")
    ) {
      return "/onboarding";
    }
    return requested;
  }

  if (billingDestination) return requested;
  // Quem entra para aceitar um convite ainda não tem plano nem equipe: o
  // aceite é o que libera o acesso, então a tela do convite vem primeiro.
  if (requested.startsWith("/convites/")) return requested;

  if (input.subscriptionStatus === "PENDING") {
    return "/billing/pending";
  }
  if (["PAST_DUE", "SUSPENDED"].includes(input.subscriptionStatus || "")) {
    return "/billing/past-due";
  }
  if (["CANCELED", "EXPIRED"].includes(input.subscriptionStatus || "")) {
    return "/billing/expired";
  }

  return safeInternalPath(input.entitlementRedirect, "/planos");
}

function firstDetail(value: unknown): string | null {
  const direct = sanitizePublicMessage(value);
  if (direct) return direct;

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstDetail(item);
      if (found) return found;
    }
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) {
      const found = firstDetail(item);
      if (found) return found;
    }
  }
  return null;
}

export function extractApiErrorMessage(
  payload: ApiErrorEnvelope | null | undefined,
  fallback: string,
): string {
  const envelopeMessage = sanitizePublicMessage(payload?.error?.message);
  if (envelopeMessage) return envelopeMessage;

  const detail = sanitizePublicMessage(payload?.detail);
  if (detail) return detail;

  const nonField = firstDetail(payload?.non_field_errors);
  if (nonField) return nonField;

  const fieldDetail = firstDetail(payload?.error?.details);
  return fieldDetail || fallback;
}

export function createSingleFlight<T>(): (
  factory: () => Promise<T>,
) => Promise<T> {
  let active: Promise<T> | null = null;

  return (factory) => {
    if (active) return active;
    active = factory().finally(() => {
      active = null;
    });
    return active;
  };
}

export function prepareRetryRequest<
  T extends {
    headers: Record<string, unknown>;
    data?: unknown;
  },
>(request: T, accessToken: string): T {
  request.headers.Authorization = `Bearer ${accessToken}`;
  return request;
}
