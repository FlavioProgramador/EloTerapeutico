/**
 * Espelho, só para a interface, da matriz de capacidades do backend
 * (backend/apps/organizations/permissions/capabilities.py).
 *
 * Esconder um item aqui não é autorização: o backend continua validando cada
 * pedido. Isto só evita mostrar à equipe telas que ela não pode usar.
 */

import type { MembershipRole } from "./types";

export type Capability =
  | "patients.view"
  | "patients.export"
  | "assistant.use"
  | "scheduling.view"
  | "records.view"
  | "finances.view"
  | "documents.view"
  | "forms.view"
  | "communications.view"
  | "reports.view"
  | "organization.manage_billing"
  | "organization.manage_settings";

const ALL: readonly Capability[] = [
  "patients.view",
  "patients.export",
  "assistant.use",
  "scheduling.view",
  "records.view",
  "finances.view",
  "documents.view",
  "forms.view",
  "communications.view",
  "reports.view",
  "organization.manage_billing",
  "organization.manage_settings",
];

const ROLE_CAPABILITIES: Record<MembershipRole, readonly Capability[]> = {
  owner: ALL,
  admin: ALL,
  therapist: [
    "patients.view",
    "patients.export",
    "assistant.use",
    "scheduling.view",
    "records.view",
    "finances.view",
    "documents.view",
    "forms.view",
    "communications.view",
    "reports.view",
  ],
  receptionist: ["patients.view", "scheduling.view", "communications.view"],
  finance: ["patients.view", "finances.view", "reports.view"],
  viewer: ["patients.view", "scheduling.view", "documents.view", "forms.view", "reports.view"],
};

/** Sem papel conhecido (contexto ainda carregando), não esconde nada. */
export function roleCan(role: MembershipRole | null | undefined, capability: Capability): boolean {
  if (!role) return true;
  return (ROLE_CAPABILITIES[role] ?? []).includes(capability);
}
