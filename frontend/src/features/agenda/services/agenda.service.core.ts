import { api } from "@/lib/api";
import type { Appointment as LegacyAppointment } from "@/types";
import type {
  AgendaAppointment,
  AgendaRoom,
  AgendaSettings,
  AgendaSettingsUpdate,
  AppointmentReminder,
  RecurrenceScope,
  AppointmentFilters,
  AppointmentRecurrence,
  CreateAppointmentPayload,
  CreatePackagePayload,
  CreateScheduleBlockPayload,
  PaginatedAgendaResponse,
  PatientPackage,
  ScheduleBlock,
  SkippedOccurrence,
  TelemedicineRoom,
  TimeSlot,
} from "../types";

function buildParams(filters?: Record<string, unknown>) {
  const params = new URLSearchParams();
  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    params.set(key, String(value));
  });
  return params.toString();
}

function normalizePage<T>(
  data: PaginatedAgendaResponse<T> | T[],
): PaginatedAgendaResponse<T> {
  if (Array.isArray(data)) {
    return {
      pagination: {
        count: data.length,
        total_pages: 1,
        current_page: 1,
        next: null,
        previous: null,
      },
      results: data,
    };
  }
  return data;
}

async function listAppointmentPage(filters?: AppointmentFilters) {
  const query = buildParams(filters as Record<string, unknown>);
  const response = await api.get<
    PaginatedAgendaResponse<AgendaAppointment> | AgendaAppointment[]
  >(`scheduling/appointments/${query ? `?${query}` : ""}`);
  return normalizePage(response.data);
}

async function listLegacyAppointments(
  filters?: AppointmentFilters,
): Promise<LegacyAppointment[]> {
  const page = await listAppointmentPage(filters);
  return page.results as unknown as LegacyAppointment[];
}

export const agendaService = {
  list: listLegacyAppointments,

  appointments: {
    list: listAppointmentPage,
    get: async (id: number) =>
      (await api.get<AgendaAppointment>(`scheduling/appointments/${id}/`)).data,
    create: async (payload: CreateAppointmentPayload) =>
      (
        await api.post<AgendaAppointment & { skipped_occurrences?: SkippedOccurrence[] }>(
          "scheduling/appointments/",
          payload,
        )
      ).data,
    update: async (id: number, payload: Partial<CreateAppointmentPayload>) =>
      (
        await api.patch<AgendaAppointment>(
          `scheduling/appointments/${id}/`,
          payload,
        )
      ).data,
    cancel: async (
      id: number,
      payload: { cancellation_reason: string; scope: RecurrenceScope; notify_patient?: boolean },
    ) =>
      (
        await api.post<AgendaAppointment & { cancelled_count?: number; patient_notified?: boolean }>(
          `scheduling/appointments/${id}/cancel/`,
          payload,
        )
      ).data,
    /** Sessões que já terminaram sem marcar realizada nem falta (até 20, com o total). */
    awaitingOutcome: async () =>
      (
        await api.get<{ count: number; results: AgendaAppointment[] }>(
          "scheduling/appointments/awaiting-outcome/",
        )
      ).data,
    transition: async (
      id: number,
      action: "confirm" | "cancel" | "complete" | "mark-no-show",
      payload?: Record<string, unknown>,
    ) =>
      (
        await api.post<AgendaAppointment>(
          `scheduling/appointments/${id}/${action}/`,
          payload || {},
        )
      ).data,
    reschedule: async (
      id: number,
      payload: Partial<CreateAppointmentPayload>,
    ) =>
      (
        await api.post<AgendaAppointment>(
          `scheduling/appointments/${id}/reschedule/`,
          payload,
        )
      ).data,
    remove: async (id: number) => {
      await api.delete(`scheduling/appointments/${id}/`);
    },
    checkAvailability: async (payload: {
      date: string;
      duration: number;
      therapist_id?: number;
      patient_id?: number;
      room_id?: number;
    }) =>
      (
        await api.post<TimeSlot[]>(
          "scheduling/appointments/check-availability/",
          payload,
        )
      ).data,
    exportUrl: (filters?: AppointmentFilters) => {
      const query = buildParams(filters as Record<string, unknown>);
      return `scheduling/appointments/export/${query ? `?${query}` : ""}`;
    },
  },

  settings: {
    get: async () =>
      (await api.get<AgendaSettings>("scheduling/agenda-settings/")).data,
    update: async (payload: AgendaSettingsUpdate) =>
      (await api.patch<AgendaSettings>("scheduling/agenda-settings/", payload))
        .data,
  },

  reminders: {
    list: async (filters?: { status?: string; appointment?: number; page_size?: number }) => {
      const query = buildParams(filters);
      const response = await api.get<
        PaginatedAgendaResponse<AppointmentReminder> | AppointmentReminder[]
      >(`scheduling/reminders/${query ? `?${query}` : ""}`);
      return normalizePage(response.data);
    },
    cancel: async (id: number) =>
      (await api.post<AppointmentReminder>(`scheduling/reminders/${id}/cancel/`, {}))
        .data,
  },

  rooms: {
    list: async () => {
      const response = await api.get<
        AgendaRoom[] | PaginatedAgendaResponse<AgendaRoom>
      >("scheduling/rooms/?page_size=100");
      return Array.isArray(response.data)
        ? response.data
        : response.data.results;
    },
  },

  blocks: {
    list: async (filters?: Record<string, unknown>) => {
      const query = buildParams(filters);
      const response = await api.get<PaginatedAgendaResponse<ScheduleBlock>>(
        `scheduling/schedule-blocks/${query ? `?${query}` : ""}`,
      );
      return normalizePage(response.data);
    },
    create: async (payload: CreateScheduleBlockPayload) =>
      (await api.post<ScheduleBlock>("scheduling/schedule-blocks/", payload)).data,
    update: async (id: number, payload: Partial<CreateScheduleBlockPayload>) =>
      (await api.patch<ScheduleBlock>(`scheduling/schedule-blocks/${id}/`, payload))
        .data,
    remove: async (id: number) => {
      await api.delete(`scheduling/schedule-blocks/${id}/`);
    },
  },

  recurrences: {
    list: async (filters?: Record<string, unknown>) => {
      const query = buildParams(filters);
      const response = await api.get<
        PaginatedAgendaResponse<AppointmentRecurrence>
      >(`scheduling/appointment-recurrences/${query ? `?${query}` : ""}`);
      return normalizePage(response.data);
    },
    update: async (id: number, payload: Record<string, unknown>) =>
      (
        await api.patch<AppointmentRecurrence>(
          `scheduling/appointment-recurrences/${id}/`,
          payload,
        )
      ).data,
    action: async (id: number, action: "pause" | "reactivate" | "end") =>
      (
        await api.post<AppointmentRecurrence>(
          `scheduling/appointment-recurrences/${id}/${action}/`,
          {},
        )
      ).data,
    applyChange: async (
      id: number,
      payload: {
        scope: RecurrenceScope;
        occurrence_id: number;
        changes: Record<string, unknown>;
      },
    ) =>
      (
        await api.post(
          `scheduling/appointment-recurrences/${id}/apply-change/`,
          payload,
        )
      ).data,
  },

  packages: {
    list: async (filters?: Record<string, unknown>) => {
      const query = buildParams(filters);
      const response = await api.get<PaginatedAgendaResponse<PatientPackage>>(
        `scheduling/patient-packages/${query ? `?${query}` : ""}`,
      );
      return normalizePage(response.data);
    },
    create: async (payload: CreatePackagePayload) =>
      (await api.post<PatientPackage>("scheduling/patient-packages/", payload))
        .data,
    update: async (id: number, payload: Partial<CreatePackagePayload>) =>
      (
        await api.patch<PatientPackage>(
          `scheduling/patient-packages/${id}/`,
          payload,
        )
      ).data,
    addSession: async (id: number, payload: CreateAppointmentPayload) =>
      (
        await api.post<AgendaAppointment>(
          `scheduling/patient-packages/${id}/add-session/`,
          payload,
        )
      ).data,
    action: async (id: number, action: "cancel" | "renew", payload = {}) =>
      (
        await api.post<PatientPackage>(
          `scheduling/patient-packages/${id}/${action}/`,
          payload,
        )
      ).data,
    removeSession: async (sessionId: number) => {
      await api.delete(`scheduling/package-sessions/${sessionId}/`);
    },
  },

  telemedicine: {
    list: async (filters?: Record<string, unknown>) => {
      const query = buildParams(filters);
      const response = await api.get<PaginatedAgendaResponse<TelemedicineRoom>>(
        `scheduling/telemedicine/${query ? `?${query}` : ""}`,
      );
      return normalizePage(response.data);
    },
    regenerate: async (id: number) =>
      (
        await api.post<TelemedicineRoom>(
          `scheduling/telemedicine/${id}/regenerate-link/`,
          {},
        )
      ).data,
    open: async (id: number) =>
      (
        await api.post<{ professional_link: string }>(
          `scheduling/telemedicine/${id}/open-room/`,
          {},
        )
      ).data,
  },
};
