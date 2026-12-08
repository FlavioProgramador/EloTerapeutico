import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

export interface FormOption {
  id: number;
  name: string;
  category: string;
}

export interface PatientFormSubmission {
  id: number;
  form_name: string;
  status: "draft" | "submitted" | "reviewed" | "archived";
  sent_at: string;
  submitted_at: string | null;
  score: number | null;
  score_band: string;
  reviewed_at?: string | null;
  /** Itens de escala que pedem atenção (regra fixa, não é IA). */
  attention?: string[];
}

export interface PatientForms {
  can_send: boolean;
  forms: FormOption[];
  templates: FormOption[];
  submissions: PatientFormSubmission[];
}

export interface PatientFormAnswer {
  id: number;
  type: string;
  label: string;
  value: unknown;
}

export interface IssuedFormLink extends PatientFormSubmission {
  path: string;
  /** O mesmo formulário já estava pendente: o envio foi reaproveitado. */
  reused?: boolean;
  /** Uma automação da clínica também envia este formulário. */
  automatic_delivery?: boolean;
}

export type FormChoice = { form: number } | { template: number };

const key = (patientId: number) => ["patient-forms", patientId] as const;

/** Cria (ou reaproveita) o envio do formulário e devolve o link. */
export async function sendPatientForm(patientId: number, choice: FormChoice) {
  return (await api.post<IssuedFormLink>(`forms/patients/${patientId}/`, choice)).data;
}

/** Manda por e-mail, para o endereço do cadastro, um envio já criado. */
export async function emailPatientForm(patientId: number, submissionId: number) {
  return (await api.post<{ status: string }>(`forms/patients/${patientId}/${submissionId}/email/`)).data;
}

export function usePatientForms(patientId: number, enabled = true) {
  return useQuery({
    queryKey: key(patientId),
    queryFn: async () => (await api.get<PatientForms>(`forms/patients/${patientId}/`)).data,
    enabled: enabled && patientId > 0,
  });
}

export function usePatientFormAnswers(patientId: number, submissionId: number) {
  return useQuery({
    queryKey: [...key(patientId), "answers", submissionId],
    queryFn: async () =>
      (
        await api.get<PatientFormSubmission & { answers: PatientFormAnswer[] }>(
          `forms/patients/${patientId}/${submissionId}/`,
        )
      ).data,
    // Dado clínico: não fica no cache depois que a janela fecha.
    gcTime: 0,
    staleTime: 0,
  });
}

export function usePatientFormActions(patientId: number) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: key(patientId), exact: true });
  const send = useMutation({
    mutationFn: (choice: FormChoice) => sendPatientForm(patientId, choice),
    onSuccess: () => {
      // Um modelo usado vira formulário da clínica.
      void client.invalidateQueries({ queryKey: ["forms"] });
      return refresh();
    },
  });
  const link = useMutation({
    mutationFn: async (submissionId: number) =>
      (await api.post<IssuedFormLink>(`forms/patients/${patientId}/${submissionId}/link/`)).data,
  });
  const email = useMutation({
    mutationFn: (submissionId: number) => emailPatientForm(patientId, submissionId),
  });
  const cancel = useMutation({
    mutationFn: async (submissionId: number) =>
      (await api.post<PatientFormSubmission>(`forms/patients/${patientId}/${submissionId}/cancel/`)).data,
    onSuccess: refresh,
  });
  return { send, link, email, cancel };
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Texto de uma resposta, do jeito que a pessoa leu a pergunta. */
export function answerText(answer: Pick<PatientFormAnswer, "type" | "value">): string {
  const { value } = answer;
  if (value === null || value === undefined || value === "") return "Sem resposta";
  if (Array.isArray(value)) return value.length ? value.map(String).join(", ") : "Sem resposta";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  const date = answer.type === "date" && typeof value === "string" ? DATE.exec(value) : null;
  return date ? `${date[3]}/${date[2]}/${date[1]}` : String(value);
}

/** Número pronto para o wa.me, ou nulo quando não dá para usar. */
export function whatsappNumber(value?: string | null): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits.length >= 12 && digits.length <= 15 ? digits : null;
}
