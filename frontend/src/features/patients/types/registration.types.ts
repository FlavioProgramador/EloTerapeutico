/** Contratos do link de cadastro enviado ao paciente. */

export type RegistrationState =
  | "none"
  | "sent"
  | "expired"
  | "submitted"
  | "applied"
  | "discarded";

export interface RegistrationStatus {
  status: RegistrationState;
  invite: {
    created_at: string;
    expires_at: string;
    used_at: string | null;
    active: boolean;
  } | null;
  submission: {
    id: number;
    status: "pending" | "applied" | "discarded";
    submitted_at: string;
    reviewed_at: string | null;
  } | null;
}

export interface IssuedRegistrationLink {
  /** Caminho relativo com o token no fragmento (#token=...). */
  path: string;
  url: string;
  expires_at: string;
  status: RegistrationStatus;
}

export interface RegistrationReviewField {
  key: string;
  label: string;
  current: string;
  submitted: string;
  changed: boolean;
}

export interface RegistrationReview {
  id: number;
  submitted_at: string;
  consent_accepted_at: string;
  consent_version: string;
  fields: RegistrationReviewField[];
}

/** Dados mínimos do paciente usados pelo modal do link. */
export interface RegistrationLinkPatient {
  id: number;
  name: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
}
