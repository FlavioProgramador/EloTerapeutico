/**
 * Chamadas públicas do link de cadastro. Sem sessão: o BFF só confere a
 * origem. O token vai no corpo, nunca na URL, e não é guardado no navegador.
 */

const PUBLIC_BASE = "/api/backend/patients/registration/public";

export interface RegistrationContext {
  clinic_name: string;
  patient_first_name: string;
  expires_at: string;
  consent_version: string;
  consent_text: string;
}

export type UnavailableReason = "invalid" | "expired" | "used";

export class RegistrationUnavailableError extends Error {
  constructor(
    public reason: UnavailableReason,
    message: string,
  ) {
    super(message);
  }
}

export class RegistrationValidationError extends Error {
  constructor(public fields: unknown) {
    super("Alguns campos precisam de ajuste.");
  }
}

async function publicPost<T>(path: string, payload: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${PUBLIC_BASE}/${path}/`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Sem conexão no momento. Confira a internet e tente de novo.");
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 410) {
    const code = String(data.code ?? "").replace("link_", "");
    const reason: UnavailableReason =
      code === "expired" || code === "used" ? code : "invalid";
    throw new RegistrationUnavailableError(
      reason,
      typeof data.detail === "string" ? data.detail : "Este link não está disponível.",
    );
  }
  if (response.status === 400) throw new RegistrationValidationError(data);
  if (response.status === 429 || response.status === 403) {
    throw new Error("Muitas tentativas seguidas. Aguarde um minuto e tente de novo.");
  }
  if (!response.ok) {
    throw new Error("O cadastro está indisponível agora. Tente de novo em instantes.");
  }
  return data as T;
}

export const registrationService = {
  context: (token: string) => publicPost<RegistrationContext>("context", { token }),
  submit: (token: string, payload: Record<string, unknown>) =>
    publicPost<{ submitted: true }>("submit", { token, ...payload }),
};
