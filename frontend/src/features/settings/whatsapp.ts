import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

export type WhatsAppMode = "whatsapp_manual" | "whatsapp";
export type WhatsAppMessageKey = "reminder" | "reminder_2h" | "birthday" | "payment" | "cancel" | "clinic_alert";

export interface WhatsAppMessage {
  key: WhatsAppMessageKey;
  enabled: boolean;
  body: string;
  default_body: string;
  /** O mesmo texto com {{1}}, {{2}}..., do jeito que a Meta pede. */
  meta_text: string;
  meta_name: string;
  lead: number;
  leads: number[];
  email_active: boolean;
  variables: string[];
}

export interface WhatsAppConfig {
  mode: WhatsAppMode;
  api_ready: boolean;
  api_number: string;
  plan_allows_api: boolean;
  clinic_phone: string;
  otp_meta_name: string;
  messages: WhatsAppMessage[];
  can_manage: boolean;
}

export interface WhatsAppUpdate {
  mode?: WhatsAppMode;
  clinic_phone?: string;
  otp_meta_name?: string;
  message?: { key: WhatsAppMessageKey; enabled?: boolean; lead?: number; body?: string; meta_name?: string };
}

const key = (organizationId?: string) => ["settings", "whatsapp", organizationId] as const;

export function useWhatsApp(enabled = true) {
  const id = useOrganization().activeOrganization?.id;
  return useQuery({
    queryKey: key(id),
    queryFn: async () => (await api.get<WhatsAppConfig>("communications/whatsapp/")).data,
    enabled: Boolean(id) && enabled,
    retry: false,
  });
}

export function useUpdateWhatsApp() {
  const id = useOrganization().activeOrganization?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: WhatsAppUpdate) =>
      (await api.patch<WhatsAppConfig>("communications/whatsapp/", payload)).data,
    onSuccess: (data) => {
      client.setQueryData(key(id), data);
      // São as mesmas automações da tela Comunicações, e a página de agendamento depende do código.
      void client.invalidateQueries({ queryKey: ["communications"] });
      void client.invalidateQueries({ queryKey: ["settings", "booking-page"] });
    },
  });
}

const SAMPLE: Record<string, string> = {
  patient_name: "Carla",
  payer_name: "Carla",
  therapist_name: "Ana Souza",
  clinic_name: "sua clínica",
  appointment_date: "12/03/2027",
  appointment_time: "14:00",
  appointment_location: "Presencial",
  confirmation_link: "https://elo.exemplo/confirmar",
  cancellation_link: "https://elo.exemplo/cancelar",
  reschedule_link: "https://elo.exemplo/remarcar",
  payment_amount: "R$ 180,00",
  payment_due_date: "15/03/2027",
};

export const VARIABLE_LABELS: Record<string, string> = {
  patient_name: "Paciente",
  payer_name: "Quem paga",
  therapist_name: "Profissional",
  clinic_name: "Clínica",
  appointment_date: "Data",
  appointment_time: "Hora",
  appointment_location: "Modalidade",
  confirmation_link: "Link de confirmação",
  cancellation_link: "Link de cancelamento",
  reschedule_link: "Link de remarcação",
  payment_amount: "Valor",
  payment_due_date: "Vencimento",
};

/** Como a mensagem chega, com dados de exemplo. */
export function previewMessage(body: string): string {
  return body.replace(/{{\s*([a-z_]+)\s*}}/g, (match, name: string) => SAMPLE[name] ?? match);
}

export function unknownMessageVariables(body: string, allowed: readonly string[]): string[] {
  return [...body.matchAll(/{{\s*([^{}]*?)\s*}}/g)].map((match) => match[1]).filter((name) => !allowed.includes(name));
}
