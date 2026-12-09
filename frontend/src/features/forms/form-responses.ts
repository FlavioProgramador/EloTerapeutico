import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

import type { IssuedFormLink, PatientFormSubmission } from "./patient-forms";
import type { ResponseTab } from "./responses-format";

export interface FormResponseRow {
  id: number;
  patient: { id: number; name: string } | null;
  status: PatientFormSubmission["status"];
  sent_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  score: number | null;
  score_band: string;
  /** Itens de escala que pedem atenção (regra fixa, não é IA). */
  attention: string[];
  link_expires_at: string | null;
}

export interface FormResponsesPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: FormResponseRow[];
  counts: Record<ResponseTab, number>;
  form: { id: number; name: string };
}

const PAGE_SIZE = 30;
export const responsesKey = (formId: number) => ["form-responses", formId] as const;

export function useFormResponses(formId: number, tab: ResponseTab, page: number) {
  return useQuery({
    queryKey: [...responsesKey(formId), tab, page],
    queryFn: async () =>
      (
        await api.get<FormResponsesPage>(`forms/${formId}/responses/`, {
          params: { tab, page, page_size: PAGE_SIZE },
        })
      ).data,
    // Nomes de pacientes: não guardar depois que o painel fecha.
    gcTime: 0,
    placeholderData: (previous) => previous,
  });
}

/** Ações do painel. Cada uma recarrega o painel, a lista e o prontuário do paciente. */
export function useResponseActions(formId: number) {
  const client = useQueryClient();
  const refresh = (patientId: number) =>
    Promise.all([
      client.invalidateQueries({ queryKey: responsesKey(formId) }),
      client.invalidateQueries({ queryKey: ["forms"] }),
      client.invalidateQueries({ queryKey: ["patient-forms", patientId] }),
    ]);
  // URLs por extenso: o validador de contrato da API só confere caminhos literais.
  const review = useMutation({
    mutationFn: async ({ patientId, submissionId, reviewed }: Target & { reviewed: boolean }) =>
      (await api.post<PatientFormSubmission>(`forms/patients/${patientId}/${submissionId}/review/`, { reviewed })).data,
    onSuccess: (_data, target) => refresh(target.patientId),
  });
  const link = useMutation({
    mutationFn: async ({ patientId, submissionId }: Target) =>
      (await api.post<IssuedFormLink>(`forms/patients/${patientId}/${submissionId}/link/`)).data,
    onSuccess: (_data, target) => refresh(target.patientId),
  });
  const email = useMutation({
    mutationFn: async ({ patientId, submissionId }: Target) =>
      (await api.post<{ status: string }>(`forms/patients/${patientId}/${submissionId}/email/`)).data,
  });
  const cancel = useMutation({
    mutationFn: async ({ patientId, submissionId }: Target) =>
      (await api.post<PatientFormSubmission>(`forms/patients/${patientId}/${submissionId}/cancel/`)).data,
    onSuccess: (_data, target) => refresh(target.patientId),
  });
  return { review, link, email, cancel };
}

interface Target {
  patientId: number;
  submissionId: number;
}
