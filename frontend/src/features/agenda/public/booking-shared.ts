// Tipos, textos e utilitários comuns da página pública de agendamento.

import type { ClinicContact } from "./booking-contact";

// Pelo BFF, como as demais páginas públicas: o navegador não fala direto com a API.
export const API_URL = "/api/backend/";

export type Modality = "in_person" | "online";

export interface PublicTherapist {
  id: string;
  name: string;
  session_minutes: number;
  modalities: Modality[];
  intro: string;
  requires_approval: boolean;
  /** Perfil: só vem preenchido quando o profissional escolhe mostrar. */
  title: string;
  council: string;
  specialties: string[];
  bio: string;
  has_photo: boolean;
  /** Valor de referência, quando a clínica escolhe mostrar. */
  price: string | null;
}

export interface BookingContext {
  clinic_name: string;
  therapists: PublicTherapist[];
  primary_color: string;
  secondary_color: string;
  welcome: string;
  description: string;
  policy: string;
  has_logo: boolean;
  has_banner: boolean;
  require_cpf: boolean;
  require_verification: boolean;
  verification_available: boolean;
  /** Só vem quando a clínica escolhe mostrar. */
  contact?: ClinicContact | null;
  faq?: Array<{ question: string; answer: string }>;
  /** O número de WhatsApp da clínica está conectado. */
  whatsapp_reminders?: boolean;
}

export interface Done {
  status: "pending" | "confirmed";
  start: string;
  therapist: string;
}

export const MODALITY_LABEL: Record<Modality, string> = { in_person: "Presencial", online: "Online" };
export const EMPTY_FORM = { full_name: "", email: "", phone: "", message: "", website: "", cpf: "", code: "", whatsapp: false };
export const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const hourFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
export const nextLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });

/** Campos com erro: a API os devolve dentro de `error.details`. */
export function errorFields(data: unknown): Record<string, unknown> {
  const body = (data ?? {}) as { error?: { details?: unknown } };
  const details = body.error?.details;
  return (details && typeof details === "object" ? details : body) as Record<string, unknown>;
}

export function errorMessage(data: unknown, fallback: string) {
  if (data && typeof data === "object") {
    for (const value of Object.values(errorFields(data))) {
      if (typeof value === "string") return value;
      if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    }
  }
  return fallback;
}

export type Step = "pick" | "form" | "done" | "interest" | "waiting";

export type BookingForm = typeof EMPTY_FORM;
