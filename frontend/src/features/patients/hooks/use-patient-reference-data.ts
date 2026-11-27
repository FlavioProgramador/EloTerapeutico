"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import {
  buildPatientListParams,
  type PatientListFilters,
  type PatientPageData,
} from "../components/patient-list-config";
import type { PatientListItem } from "../components/patient-list-item";
import type { PatientMetrics } from "../types";
import { useConfirm } from "@/components/ui/confirm-dialog";

interface Options {
  params: URLSearchParams;
  search: string;
  filters: PatientListFilters;
  birthdaysOnly: boolean;
  pageSize: number;
}

export function usePatientReferenceData({
  params,
  search,
  filters,
  birthdaysOnly,
  pageSize,
}: Options) {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [exporting, setExporting] = useState(false);

  const list = useQuery({
    queryKey: ["patients", "reference-list", params.toString()],
    queryFn: () =>
      api
        .get<PatientPageData>(`patients/?${params.toString()}`)
        .then((response) => response.data),
    placeholderData: (previous) => previous,
  });

  const metrics = useQuery({
    queryKey: ["patients", "dashboard-metrics"],
    queryFn: () =>
      api
        .get<PatientMetrics>("patients/dashboard-metrics/")
        .then((response) => response.data),
  });

  const birthdayCount = useQuery({
    queryKey: ["patients", "birthday-count"],
    queryFn: () =>
      api
        .get<PatientPageData>("patients/?birthdays=true&page=1&page_size=1")
        .then((response) => response.data.pagination.count),
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["patients", "reference-list"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["patients", "dashboard-metrics"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["patients", "birthday-count"],
      }),
    ]);

  const reminder = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      api.patch(`patients/${id}/reminders/`, { enabled }),
    // Mostra a mudança na hora; volta atrás se o servidor recusar.
    onMutate: async ({ id, enabled }) => {
      await queryClient.cancelQueries({ queryKey: ["patients", "reference-list"] });
      const snapshot = queryClient.getQueriesData({ queryKey: ["patients", "reference-list"] });
      queryClient.setQueriesData({ queryKey: ["patients", "reference-list"] }, (old: unknown) => {
        if (!old || typeof old !== "object" || !("results" in old)) return old;
        const page = old as { results: Array<{ id: number; reminders_enabled?: boolean }> };
        return {
          ...page,
          results: page.results.map((item) =>
            item.id === id ? { ...item, reminders_enabled: enabled } : item,
          ),
        };
      });
      return { snapshot };
    },
    onError: (_error, _values, context) => {
      context?.snapshot.forEach(([key, value]) => queryClient.setQueryData(key, value));
      toast.error("Não foi possível atualizar os lembretes.");
    },
    onSuccess: async (_, values) => {
      await queryClient.invalidateQueries({
        queryKey: ["patients", "reference-list"],
      });
      toast.success(
        values.enabled ? "Lembretes ativados." : "Lembretes desativados.",
      );
    },
  });

  const deactivate = useMutation({
    mutationFn: (id: number) => api.post(`patients/${id}/deactivate/`),
    onSuccess: async () => {
      await refresh();
      toast.success("Paciente inativado com sucesso.");
    },
    onError: () => toast.error("Não foi possível inativar o paciente."),
  });

  const archive = useMutation({
    mutationFn: (id: number) => api.delete(`patients/${id}/`),
    onSuccess: async () => {
      await refresh();
      toast.success("Paciente arquivado com sucesso.");
    },
    onError: () => toast.error("Não foi possível arquivar o paciente."),
  });

  const restore = useMutation({
    mutationFn: (id: number) => api.post(`patients/${id}/restore/`),
    onSuccess: async () => {
      await refresh();
      toast.success("Paciente restaurado com sucesso.");
    },
    onError: () => toast.error("Não foi possível restaurar o paciente."),
  });

  const exportCsv = async () => {
    try {
      setExporting(true);
      const exportParams = buildPatientListParams(
        search,
        filters,
        1,
        pageSize,
        birthdaysOnly,
      );
      exportParams.delete("page");
      exportParams.delete("page_size");
      const response = await api.get(
        `patients/export-csv/?${exportParams.toString()}`,
        { responseType: "blob" },
      );
      const objectUrl = URL.createObjectURL(response.data as Blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "pacientes.csv";
      link.click();
      URL.revokeObjectURL(objectUrl);
      toast.success("Exportação concluída.");
    } catch {
      toast.error("Não foi possível exportar os pacientes.");
    } finally {
      setExporting(false);
    }
  };

  const deactivatePatient = async (patient: PatientListItem) => {
    const confirmed = await confirm({
      title: "Inativar este paciente?",
      description: `${patient.display_name} sai da lista de ativos. O histórico e o prontuário são preservados.`,
      confirmLabel: "Inativar",
      tone: "danger",
    });
    if (confirmed) deactivate.mutate(patient.id);
  };

  const archivePatient = async (patient: PatientListItem) => {
    const confirmed = await confirm({
      title: "Arquivar este paciente?",
      description: `${patient.display_name} sai da listagem ativa. O histórico é preservado.`,
      confirmLabel: "Arquivar",
      tone: "danger",
    });
    if (confirmed) archive.mutate(patient.id);
  };

  return {
    list,
    metrics,
    birthdayCount,
    reminder,
    deactivate,
    archive,
    restore,
    exporting,
    exportCsv,
    deactivatePatient,
    archivePatient,
    refresh,
  };
}
