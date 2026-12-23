/**
 * Clínica que exige a verificação em duas etapas.
 *
 * Quem decide é o servidor, a cada pedido. Aqui só reconhecemos a resposta dele
 * para levar a pessoa à tela que configura o app autenticador.
 */

import type { OrganizationMembership } from "./types";

export const MFA_SETUP_REQUIRED_CODE = "MFA_SETUP_REQUIRED";
const MFA_SETUP_REQUIRED_EVENT = "elo:mfa-setup-required";

export function isMfaSetupRequired(status: number | undefined, payload: unknown): boolean {
  if (status !== 403 || !payload || typeof payload !== "object") return false;
  const error = (payload as { error?: { code?: unknown } }).error;
  return error?.code === MFA_SETUP_REQUIRED_CODE;
}

export function needsMfaSetup(
  membership: Pick<OrganizationMembership, "mfa_setup_required"> | null | undefined,
): boolean {
  return membership?.mfa_setup_required === true;
}

/** A exigência foi ligada com o sistema aberto: o contexto guardado ficou velho. */
export function announceMfaSetupRequired(target: EventTarget | undefined = globalThis.window): void {
  target?.dispatchEvent(new Event(MFA_SETUP_REQUIRED_EVENT));
}

export function onMfaSetupRequired(
  listener: () => void,
  target: EventTarget | undefined = globalThis.window,
): () => void {
  target?.addEventListener(MFA_SETUP_REQUIRED_EVENT, listener);
  return () => target?.removeEventListener(MFA_SETUP_REQUIRED_EVENT, listener);
}
