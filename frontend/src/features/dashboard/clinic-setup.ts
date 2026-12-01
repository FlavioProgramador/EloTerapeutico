import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

export type SetupStepId = "patients" | "agenda" | "clinic" | "bank" | "documents" | "invoice";

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  current?: number;
  goal?: number;
  missing?: string[];
  skipped?: boolean;
}

export interface ClinicSetup {
  steps: SetupStep[];
  done: number;
  total: number;
  dismissed: boolean;
}

const key = (organizationId?: string) => ["clinic-setup", organizationId] as const;

export function useClinicSetup(enabled: boolean) {
  const id = useOrganization().activeOrganization?.id;
  return useQuery({
    queryKey: key(id),
    queryFn: async () => (await api.get<ClinicSetup>(`organizations/${id}/clinic/setup/`)).data,
    enabled: Boolean(id) && enabled,
    // Ao voltar de um passo, o progresso já aparece atualizado.
    staleTime: 0,
  });
}

export function useUpdateClinicSetup() {
  const id = useOrganization().activeOrganization?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { dismissed?: boolean; does_not_issue_invoices?: boolean }) =>
      (await api.patch<ClinicSetup>(`organizations/${id}/clinic/setup/`, payload)).data,
    onSuccess: (data) => client.setQueryData(key(id), data),
  });
}

interface StepText {
  title: string;
  action: string;
  href: string;
  note: string;
}

/** Texto de um passo, com o que ainda falta para concluí-lo. */
export function stepText(step: SetupStep): StepText {
  switch (step.id) {
    case "patients":
      return {
        title: "Cadastre seus pacientes",
        action: "Cadastrar paciente",
        href: "/dashboard/patients?novo=1",
        note: step.done ? "Pacientes cadastrados." : `${step.current ?? 0} de ${step.goal ?? 5}. Cadastre um a um ou importe uma planilha.`,
      };
    case "agenda":
      return {
        title: "Monte a agenda da semana",
        action: "Abrir agenda",
        href: "/dashboard/agenda",
        note: step.done
          ? "Agenda em uso."
          : `${step.current ?? 0} de ${step.goal ?? 3} sessões. Uma série semanal já conclui este passo.`,
      };
    case "clinic":
      return {
        title: "Personalize sua clínica",
        action: "Completar dados",
        href: "/dashboard/configuracoes?tab=clinica",
        note: step.missing?.length ? `Falta: ${step.missing.join(", ")}.` : "Logo, telefone e endereço preenchidos.",
      };
    case "bank":
      return {
        title: "Adicione os dados bancários",
        action: "Adicionar PIX ou conta",
        href: "/dashboard/configuracoes?tab=clinica",
        note: step.done ? "Pronto para receber." : "PIX ou conta para as suas cobranças.",
      };
    case "documents":
      return {
        title: "Crie modelos de documento",
        action: "Criar modelo",
        href: "/dashboard/documentos",
        note: step.done ? "Você já tem modelos próprios." : "Recibos, declarações e relatórios com o seu texto.",
      };
    case "invoice":
      return {
        title: "Prepare a nota fiscal",
        action: "Preencher dados fiscais",
        href: "/dashboard/configuracoes?tab=nota-fiscal",
        note: step.skipped
          ? "Você informou que não emite nota."
          : step.done
            ? "Dados fiscais preenchidos."
            : "CPF ou CNPJ, regime e inscrição municipal.",
      };
  }
}

/** O próximo passo é o primeiro que falta, na ordem em que a clínica começa a operar. */
export function nextStep(steps: SetupStep[]): SetupStep | undefined {
  return steps.find((step) => !step.done);
}
