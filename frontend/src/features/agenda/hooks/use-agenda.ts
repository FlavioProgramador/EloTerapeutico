import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useConfirm } from "@/components/ui/confirm-dialog";

import { needsConfirmation, skippedOccurrencesNotice } from "../lib/booking-alerts";
import { agendaService } from "../services/agenda.service";
import type {
  AgendaSettings,
  AgendaSettingsUpdate,
  AppointmentFilters,
  RecurrenceScope,
  CreateAppointmentPayload,
  CreatePackagePayload,
  CreateScheduleBlockPayload,
} from "../types";

export const AGENDA_QUERY_KEYS = {
  appointments: ["agenda", "appointments"] as const,
  appointment: (id: number) => ["agenda", "appointments", id] as const,
  rooms: ["agenda", "rooms"] as const,
  blocks: ["agenda", "blocks"] as const,
  recurrences: ["agenda", "recurrences"] as const,
  packages: ["agenda", "packages"] as const,
  telemedicine: ["agenda", "telemedicine"] as const,
  availability: ["agenda", "availability"] as const,
  settings: ["agenda", "settings"] as const,
  reminders: ["agenda", "reminders"] as const,
};

function getErrorMessage(error: unknown, fallback: string) {
  if (!error || typeof error !== "object" || !("response" in error))
    return fallback;
  const data = (error as { response?: { data?: unknown } }).response?.data;
  if (!data || typeof data !== "object") return fallback;
  const record = data as Record<string, unknown>;
  if (typeof record.detail === "string") return record.detail;
  for (const value of Object.values(record)) {
    if (typeof value === "string") return value;
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  }
  return fallback;
}

export function getAgendaErrorMessage(error: unknown, fallback: string) {
  return getErrorMessage(error, fallback);
}

function useInvalidateAgenda() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.appointments,
      }),
      queryClient.invalidateQueries({ queryKey: AGENDA_QUERY_KEYS.blocks }),
      queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.recurrences,
      }),
      queryClient.invalidateQueries({ queryKey: AGENDA_QUERY_KEYS.packages }),
      queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.telemedicine,
      }),
      queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.availability,
      }),
      queryClient.invalidateQueries({ queryKey: AGENDA_QUERY_KEYS.reminders }),
    ]);
}

/** Resposta paginada para as telas completas da agenda. */
export function useAppointmentsPage(filters?: AppointmentFilters) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.appointments, "page", filters],
    queryFn: () => agendaService.appointments.list(filters),
  });
}

/**
 * Compatibilidade com consumidores antigos, que esperam um array, e com o
 * workspace novo, que lê `results` e `pagination`.
 */
export function useAppointments(filters?: AppointmentFilters) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.appointments, filters],
    queryFn: () => agendaService.appointments.list(filters),
    select: (page) =>
      Object.assign(page.results, {
        results: page.results,
        pagination: page.pagination,
      }),
  });
}

/** Sessões que passaram sem desfecho; mesma chave das consultas para atualizar junto. */
export function useAwaitingOutcome(enabled = true) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.appointments, "awaiting-outcome"],
    queryFn: agendaService.appointments.awaitingOutcome,
    enabled,
  });
}

export function useTodayAppointments() {
  const today = new Date();
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setHours(23, 59, 59, 999);
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.appointments, "today"],
    queryFn: () =>
      agendaService.appointments.list({
        start_time_gte: start.toISOString(),
        start_time_lte: end.toISOString(),
        page_size: 100,
      }),
    select: (page) => page.results,
  });
}

export function useAppointment(id?: number) {
  return useQuery({
    queryKey: AGENDA_QUERY_KEYS.appointment(id || 0),
    queryFn: () => agendaService.appointments.get(id!),
    enabled: Boolean(id),
  });
}

export function useRooms() {
  return useQuery({
    queryKey: AGENDA_QUERY_KEYS.rooms,
    queryFn: agendaService.rooms.list,
    staleTime: 60_000,
  });
}

export function useScheduleBlocks(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.blocks, filters],
    queryFn: () => agendaService.blocks.list(filters),
  });
}

export function useRecurrences(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.recurrences, filters],
    queryFn: () => agendaService.recurrences.list(filters),
  });
}

export function usePackages(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.packages, filters],
    queryFn: () => agendaService.packages.list(filters),
  });
}

export function useTelemedicine(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.telemedicine, filters],
    queryFn: () => agendaService.telemedicine.list(filters),
  });
}

export function useAvailableSlots(
  payload: {
    date: string;
    duration: number;
    therapist_id?: number;
    patient_id?: number;
    room_id?: number;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.availability, payload],
    queryFn: () => agendaService.appointments.checkAvailability(payload),
    enabled: enabled && Boolean(payload.date && payload.duration),
    staleTime: 5_000,
  });
}

export function useCreateAppointment() {
  const invalidate = useInvalidateAgenda();
  const confirm = useConfirm();
  return useMutation({
    mutationFn: async (payload: CreateAppointmentPayload) => {
      try {
        return await agendaService.appointments.create(payload);
      } catch (error) {
        const alert = needsConfirmation(error);
        if (!alert) throw error;
        const ok = await confirm({ title: "Agendar mesmo assim?", description: alert, confirmLabel: "Agendar mesmo assim" });
        if (!ok) return null;
        return agendaService.appointments.create({ ...payload, confirm_alerts: true });
      }
    },
    onSuccess: async (created) => {
      // Nulo: a pessoa viu o alerta e preferiu não agendar.
      if (!created) return;
      await invalidate();
      const notice = skippedOccurrencesNotice(created.skipped_occurrences);
      if (notice) toast.warning("Série criada com datas de fora.", { description: notice, duration: 12_000 });
      else toast.success("Consulta agendada com sucesso.");
    },
    onError: (error) =>
      toast.error("Não foi possível agendar.", {
        description: getErrorMessage(
          error,
          "Revise os campos e os conflitos de horário.",
        ),
      }),
  });
}

export function useUpdateAppointment(id: number) {
  const invalidate = useInvalidateAgenda();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<CreateAppointmentPayload>) =>
      agendaService.appointments.update(id, payload),
    onSuccess: async () => {
      await invalidate();
      await queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.appointment(id),
      });
      toast.success("Consulta atualizada.");
    },
    onError: (error) =>
      toast.error("Não foi possível atualizar.", {
        description: getErrorMessage(
          error,
          "Verifique os conflitos de horário.",
        ),
      }),
  });
}

export function useAppointmentTransition() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: ({
      id,
      action,
      payload,
    }: {
      id: number;
      action: "confirm" | "cancel" | "complete" | "mark-no-show";
      payload?: Record<string, unknown>;
    }) => agendaService.appointments.transition(id, action, payload),
    onSuccess: async () => {
      await invalidate();
      toast.success("Status da consulta atualizado.");
    },
    onError: (error) =>
      toast.error("Não foi possível alterar o status.", {
        description: getErrorMessage(error, "Tente novamente."),
      }),
  });
}

/** Compatibilidade com o dashboard existente. */
export function useUpdateAppointmentStatus() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: ({
      id,
      status,
      cancellationReason,
    }: {
      id: number;
      status: string;
      cancellationReason?: string;
    }) => {
      const actions = {
        confirmed: "confirm",
        cancelled: "cancel",
        completed: "complete",
        missed: "mark-no-show",
      } as const;
      const action = actions[status as keyof typeof actions];
      if (!action) {
        throw new Error(`Transição de status não suportada: ${status}`);
      }
      return agendaService.appointments.transition(
        id,
        action,
        action === "cancel"
          ? {
              cancellation_reason:
                cancellationReason || "Cancelada pelo painel de controle.",
            }
          : undefined,
      );
    },
    onSuccess: async () => {
      await invalidate();
      toast.success("Status do agendamento atualizado.");
    },
    onError: (error) =>
      toast.error("Não foi possível atualizar o status.", {
        description: getErrorMessage(error, "Tente novamente."),
      }),
  });
}

export function useDeleteAppointment() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: agendaService.appointments.remove,
    onSuccess: async () => {
      await invalidate();
      toast.success("Consulta cancelada.");
    },
    onError: (error) =>
      toast.error("Não foi possível cancelar a consulta.", {
        description: getErrorMessage(error, "Tente novamente."),
      }),
  });
}

export function useCreateScheduleBlock() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: (payload: CreateScheduleBlockPayload) =>
      agendaService.blocks.create(payload),
    onSuccess: async () => {
      await invalidate();
      toast.success("Horário bloqueado.");
    },
    onError: (error) =>
      toast.error("Não foi possível bloquear o horário.", {
        description: getErrorMessage(
          error,
          "Verifique consultas e bloqueios existentes.",
        ),
      }),
  });
}

export function useCreatePackage() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: (payload: CreatePackagePayload) =>
      agendaService.packages.create(payload),
    onSuccess: async () => {
      await invalidate();
      toast.success("Pacote criado com sucesso.");
    },
    onError: (error) =>
      toast.error("Não foi possível criar o pacote.", {
        description: getErrorMessage(error, "Revise os dados informados."),
      }),
  });
}

export function useRecurrenceAction() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: number;
      action: "pause" | "reactivate" | "end";
    }) => agendaService.recurrences.action(id, action),
    onSuccess: async () => {
      await invalidate();
      toast.success("Recorrência atualizada.");
    },
  });
}

export function useTelemedicineAction() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: number;
      action: "regenerate" | "open";
    }) =>
      action === "regenerate"
        ? agendaService.telemedicine.regenerate(id)
        : agendaService.telemedicine.open(id),
    onSuccess: async (data, variables) => {
      await invalidate();
      if (variables.action === "open" && "professional_link" in data) {
        window.open(data.professional_link, "_blank", "noopener,noreferrer");
      } else {
        toast.success("Link de telemedicina atualizado.");
      }
    },
  });
}

/** Expediente, ritmo das sessões e preferências visuais do usuário. */
export function useAgendaSettings() {
  return useQuery({
    queryKey: AGENDA_QUERY_KEYS.settings,
    queryFn: agendaService.settings.get,
    staleTime: 5 * 60_000,
  });
}

export function useUpdateAgendaSettings({ silent = false }: { silent?: boolean } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AgendaSettingsUpdate) =>
      agendaService.settings.update(payload),
    // Atualização otimista: a agenda reage na hora (ex.: ocultar passadas).
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: AGENDA_QUERY_KEYS.settings });
      const previous = queryClient.getQueryData<AgendaSettings>(
        AGENDA_QUERY_KEYS.settings,
      );
      if (previous) {
        queryClient.setQueryData<AgendaSettings>(AGENDA_QUERY_KEYS.settings, {
          ...previous,
          ...payload,
          working_hours: payload.working_hours ?? previous.working_hours,
          preferences: { ...previous.preferences, ...payload.preferences },
        });
      }
      return { previous };
    },
    onError: (error, _payload, context) => {
      if (context?.previous) {
        queryClient.setQueryData(AGENDA_QUERY_KEYS.settings, context.previous);
      }
      toast.error("Não foi possível salvar as preferências.", {
        description: getErrorMessage(error, "Tente novamente."),
      });
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(AGENDA_QUERY_KEYS.settings, data);
      await queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.availability,
      });
      if (!silent) toast.success("Preferências da agenda salvas.");
    },
  });
}

export function useAppointmentReminders(filters?: {
  status?: string;
  appointment?: number;
  page_size?: number;
}) {
  return useQuery({
    queryKey: [...AGENDA_QUERY_KEYS.reminders, filters],
    queryFn: () => agendaService.reminders.list(filters),
    enabled: Boolean(filters),
  });
}

export function useCancelReminder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => agendaService.reminders.cancel(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: AGENDA_QUERY_KEYS.reminders });
      toast.success("Lembrete retirado da fila.");
    },
    onError: (error) =>
      toast.error("Não foi possível cancelar o lembrete.", {
        description: getErrorMessage(error, "Tente novamente."),
      }),
  });
}

export function useCancelAppointmentScope() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: ({
      id,
      reason,
      scope,
      notify,
    }: {
      id: number;
      reason: string;
      scope: RecurrenceScope;
      /** Avisar o paciente por WhatsApp; só vale para uma sessão. */
      notify?: boolean;
    }) =>
      agendaService.appointments.cancel(id, {
        cancellation_reason: reason,
        scope,
        ...(notify ? { notify_patient: true } : {}),
      }),
    onSuccess: async (data, variables) => {
      await invalidate();
      const count = data.cancelled_count ?? 1;
      toast.success(
        variables.scope === "occurrence" || count === 1
          ? "Sessão cancelada."
          : `${count} sessões canceladas.`,
        // Pedido e não criado: sem telefone, sem permissão do paciente ou limite do plano.
        variables.notify
          ? { description: data.patient_notified ? "O aviso ao paciente está em Comunicações." : "O aviso ao paciente não pôde ser criado." }
          : undefined,
      );
    },
    onError: (error) =>
      toast.error("Não foi possível cancelar.", {
        description: getErrorMessage(error, "Tente novamente."),
      }),
  });
}

export function useApplyRecurrenceChange() {
  const invalidate = useInvalidateAgenda();
  return useMutation({
    mutationFn: ({
      recurrenceId,
      ...payload
    }: {
      recurrenceId: number;
      scope: RecurrenceScope;
      occurrence_id: number;
      changes: Record<string, unknown>;
    }) => agendaService.recurrences.applyChange(recurrenceId, payload),
    onSuccess: async () => {
      await invalidate();
      toast.success("Horário atualizado.");
    },
    onError: (error) =>
      toast.error("Não foi possível alterar.", {
        description: getErrorMessage(error, "Tente novamente."),
      }),
  });
}
