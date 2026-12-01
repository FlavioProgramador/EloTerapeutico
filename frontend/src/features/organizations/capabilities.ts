/**
 * Permissões efetivas de quem está na clínica ativa, entregues pelo servidor
 * em `organizations/context/` (a regra fica só em
 * backend/apps/organizations/permissions).
 *
 * Esconder um item aqui não é autorização: o backend continua validando cada
 * pedido. Isto só evita mostrar à equipe telas que ela não pode usar.
 */

import type { OrganizationMembership } from "./types";

export type Capability =
  | "patients.view"
  | "patients.export"
  | "assistant.use"
  | "scheduling.view"
  | "scheduling.manage"
  | "records.view"
  | "finances.view"
  | "documents.view"
  | "forms.view"
  | "communications.view"
  | "reports.view"
  | "organization.manage_billing"
  | "organization.manage_members"
  | "organization.manage_settings";

/** Enquanto o contexto carrega, não esconde nada. */
export function can(
  membership: Pick<OrganizationMembership, "capabilities"> | null | undefined,
  capability: Capability,
): boolean {
  if (!membership?.capabilities) return true;
  return membership.capabilities.includes(capability);
}

/** Ações só do proprietário; aqui, sem contexto, a resposta é não. */
export function isOwner(membership: Pick<OrganizationMembership, "role"> | null | undefined): boolean {
  return membership?.role === "owner";
}
