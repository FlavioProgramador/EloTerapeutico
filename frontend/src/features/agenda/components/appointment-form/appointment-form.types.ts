import type { Dispatch, SetStateAction } from "react";

import type { AppointmentModality, AppointmentType } from "../../types";

export interface AppointmentFormState {
  patient: string;
  therapist: string;
  date: string;
  time: string;
  duration: string;
  modality: AppointmentModality;
  appointmentType: AppointmentType;
  /** Cadastro escolhido; vazio usa o padrão do código. */
  serviceType: string;
  /** A pessoa digitou o valor: a sugestão não sobrescreve. */
  valueTouched: boolean;
  room: string;
  sessionValue: string;
  notes: string;
  reminder: boolean;
  recurring: boolean;
  frequency: "weekly" | "biweekly" | "monthly" | "custom";
  /** "A cada N" semanas/meses; em "custom", a cada N semanas nos dias escolhidos. */
  interval: string;
  /** Dias da série personalizada, 0 = segunda ... 6 = domingo. */
  weekdays: number[];
  endMode: "count" | "date";
  occurrences: string;
  endsOn: string;
  conflictStrategy: "error" | "skip";
}

export type AppointmentFormSetter = Dispatch<
  SetStateAction<AppointmentFormState>
>;

/** Paciente escolhido no formulário, com o que a tela precisa mostrar. */
export interface SelectedPatient {
  id: number;
  full_name: string;
  social_name?: string;
  display_name?: string;
  masked_cpf?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  reminders_enabled?: boolean;
  therapist?: number | null;
  session_value?: string | null;
  modality?: string | null;
}
