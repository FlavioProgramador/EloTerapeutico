import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { extractApiError } from "@/lib/utils";

import type { NewPatientTask, PatientTask } from "../patient-tasks";

const keyOf = (patientId: number) => ["records", patientId, "tasks"] as const;

export function usePatientTasks(patientId: number) {
  return useQuery({
    queryKey: keyOf(patientId),
    queryFn: async () => (await api.get<PatientTask[]>(`records/patients/${patientId}/tasks/`)).data,
    enabled: Number.isFinite(patientId) && patientId > 0,
  });
}

/** O erro volta para o formulário mostrar; nada do que foi digitado se perde. */
export function useSendPatientTask(patientId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (task: NewPatientTask) =>
      (await api.post<PatientTask & { email_problem: string }>(`records/patients/${patientId}/tasks/`, task)).data,
    onSuccess: (task) => {
      void queryClient.invalidateQueries({ queryKey: keyOf(patientId) });
      if (task.email_problem) {
        toast.warning("A tarefa está no portal, mas o e-mail não saiu.", { description: task.email_problem });
      } else {
        toast.success("Tarefa enviada ao portal do paciente.");
      }
    },
  });
}

export function useArchivePatientTask(patientId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (taskId: number) => {
      await api.delete(`records/tasks/${taskId}/`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keyOf(patientId) });
      toast.success("Tarefa retirada do portal.");
    },
    onError: (error) => toast.error(extractApiError(error)),
  });
}
