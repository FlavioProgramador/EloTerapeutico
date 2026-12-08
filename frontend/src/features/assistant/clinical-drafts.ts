import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

/** Chave da clínica para os rascunhos clínicos com IA (evolução e resumo de anamnese). Desligada por padrão. */
export interface ClinicalDraftsState {
  enabled: boolean;
  /** Só o dono da clínica liga ou desliga. */
  can_manage: boolean;
  /** Provedor de IA configurado e plano com IA. */
  available: boolean;
}

export interface EvolutionDraft {
  draft: string;
  redactions: number;
  /** O texto cita outros pacientes, que aparecem como [P2], [P3]... */
  other_patients: boolean;
  review_required: true;
}

const key = (id?: string) => ["assistant", "clinical-drafts", id] as const;

export function useClinicalDrafts(enabled = true) {
  const id = useOrganization().activeOrganization?.id;
  return useQuery({
    queryKey: key(id),
    queryFn: async () => (await api.get<ClinicalDraftsState>("assistant/clinical-drafts/")).data,
    enabled: enabled && Boolean(id),
    staleTime: 60_000,
    retry: false,
  });
}

export function useSetClinicalDrafts() {
  const id = useOrganization().activeOrganization?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (value: boolean) =>
      (await api.patch<ClinicalDraftsState>("assistant/clinical-drafts/", { enabled: value })).data,
    onSuccess: (data) => client.setQueryData(key(id), data),
  });
}

export function useEvolutionDraft() {
  return useMutation({
    mutationFn: async ({ patient, notes }: { patient: number; notes: string }) =>
      (await api.post<EvolutionDraft>("assistant/evolution-draft/", { patient, notes })).data,
  });
}

export interface AnamnesisSummary {
  summary: string;
  redactions: number;
  other_patients: boolean;
  /** Perguntas sem resposta, listadas pelo sistema (sem IA). */
  unanswered: string[];
  review_required: true;
}

export function useAnamnesisSummary() {
  return useMutation({
    mutationFn: async (submission: number) =>
      (await api.post<AnamnesisSummary>("assistant/anamnesis-summary/", { submission })).data,
  });
}
