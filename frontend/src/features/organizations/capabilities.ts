/**
 * Permissões efetivas de quem está na clínica ativa, entregues pelo servidor
 * em `organizations/context/` (a regra fica só em
 * backend/apps/organizations/permissions).
 *
 * Esconder um item aqui não é autorização: o backend continua validando cada
 * pedido. Isto só evita mostrar à equipe telas que ela não pode usar.
 */

import type { OrganizationMembership } from "./types";

/** Seções de Configurações com permissão própria. */
export const SETTINGS_SECTIONS = [
  "clinic",
  "bank",
  "schedule",
  "holidays",
  "rooms",
  "service_types",
  "insurances",
  "attendance",
  "documents",
  "expense_categories",
  "suppliers",
  "payout",
  "invoice",
  "online_payments",
  "whatsapp",
  "online_booking",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type Capability =
  | `settings.${SettingsSection}_view`
  | `settings.${SettingsSection}_manage`
  | "patients.view"
  | "patients.create"
  | "patients.update"
  | "patients.archive"
  | "patients.export"
  | "assistant.use"
  | "scheduling.view"
  | "scheduling.manage"
  | "records.view"
  | "records.create"
  | "finances.view"
  | "documents.view"
  | "documents.manage"
  | "documents.view_issued"
  | "forms.view"
  | "forms.manage"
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

/** Alterar uma seção de Configurações; aqui, sem contexto, a resposta é não. */
export function canManageSection(
  membership: Pick<OrganizationMembership, "capabilities"> | null | undefined,
  section: SettingsSection,
): boolean {
  return Boolean(membership && can(membership, `settings.${section}_manage`));
}

/** Ações só do proprietário; aqui, sem contexto, a resposta é não. */
export function isOwner(membership: Pick<OrganizationMembership, "role"> | null | undefined): boolean {
  return membership?.role === "owner";
}

type Scoped = Pick<OrganizationMembership, "capabilities" | "scopes"> | null | undefined;

/** Só o próprio: quem está neste alcance não escolhe outro profissional. */
export function isOwnOnly(membership: Scoped, area: string): boolean {
  return membership?.scopes?.[area] === "own";
}

function reaches(membership: Scoped, area: string, therapistId: number | undefined, userId: number | undefined): boolean {
  const scope = membership?.scopes?.[area];
  return scope === "all" || (scope === "own" && userId !== undefined && therapistId === userId);
}

/** Editar, inativar e enviar links. Sem contexto, a resposta é não. */
export function canManagePatient(membership: Scoped, patient: { therapist?: number }, userId: number | undefined): boolean {
  return Boolean(membership) && can(membership, "patients.update") && reaches(membership, "patients.manage", patient.therapist, userId);
}

/** Abrir o prontuário. Sem contexto, a resposta é não. */
export function canOpenRecord(membership: Scoped, patient: { therapist?: number }, userId: number | undefined): boolean {
  return Boolean(membership) && can(membership, "records.view") && reaches(membership, "patients.care", patient.therapist, userId);
}
