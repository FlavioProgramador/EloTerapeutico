import type { FormEvent } from "react";
import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/contexts/auth";
import { usePatientProfessionals } from "@/features/patients/hooks/use-patients";
import { useBookingSuggestion, useCatalog } from "@/features/settings/catalogs";
import { backendWeekday } from "../lib/agenda-rules";
import {
  appointmentStart,
  appointmentTimeFromSlot,
  buildAppointmentPayload,
  calculateAppointmentEndTime,
  createInitialAppointmentForm,
  previewRecurrence,
  recurrenceProblem,
} from "../components/appointment-form/appointment-form.utils";
import type {
  AppointmentFormState,
  SelectedPatient,
} from "../components/appointment-form/appointment-form.types";
import {
  useAgendaSettings,
  useAvailableSlots,
  useCreateAppointment,
  useRooms,
} from "./use-agenda";

interface UseAppointmentFormOptions {
  open: boolean;
  defaultDate: Date;
  defaultTime: string;
  onSuccess: () => void;
}

export function useAppointmentForm({
  open,
  defaultDate,
  defaultTime,
  onSuccess,
}: UseAppointmentFormOptions) {
  const { user } = useAuth();
  const createMutation = useCreateAppointment();
  const { data: settings } = useAgendaSettings();
  const [selectedPatient, setSelectedPatient] = useState<SelectedPatient | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [form, setForm] = useState<AppointmentFormState>(() =>
    createInitialAppointmentForm(defaultDate, defaultTime, user?.id),
  );

  const { data: professionals = [] } = usePatientProfessionals();
  const { data: rooms = [] } = useRooms();
  const typesQuery = useCatalog("serviceTypes", open);
  const serviceTypes = useMemo(
    () => (typesQuery.data ?? []).filter((item) => item.is_active),
    [typesQuery.data],
  );
  const selectedType =
    form.serviceType ||
    String(serviceTypes.find((item) => item.kind === form.appointmentType && item.is_system)?.id ?? "");
  const suggestionParams = { patient: form.patient, service_type: selectedType, therapist: form.therapist };
  const suggestion = useBookingSuggestion(suggestionParams, open && Boolean(form.patient && selectedType));
  const suggestionKey = suggestion.data ? JSON.stringify([suggestionParams, suggestion.data]) : "";
  const [appliedSuggestion, setAppliedSuggestion] = useState("");
  // Cada paciente/tipo novo aplica o valor uma vez; o que a pessoa digitou prevalece.
  if (suggestionKey && suggestionKey !== appliedSuggestion) {
    setAppliedSuggestion(suggestionKey);
    const value = suggestion.data?.value;
    if (!form.valueTouched) setForm({ ...form, sessionValue: value ?? "0.00" });
  }
  const duration = Number(form.duration || 50);
  const endTime = useMemo(() => calculateAppointmentEndTime(form), [form]);
  const recurrenceDates = useMemo(() => previewRecurrence(form), [form]);
  const recurrenceError = recurrenceProblem(form);

  const slotsQuery = useAvailableSlots(
    {
      date: form.date,
      duration,
      therapist_id: form.therapist ? Number(form.therapist) : undefined,
      patient_id: form.patient ? Number(form.patient) : undefined,
      room_id: form.room ? Number(form.room) : undefined,
    },
    open && Boolean(form.date && form.therapist),
  );

  // O dia escolhido está fora do expediente configurado?
  const dayOff = useMemo(() => {
    if (!settings || !form.date) return false;
    const date = new Date(`${form.date}T12:00:00`);
    const day = settings.working_hours.find((item) => item.weekday === backendWeekday(date));
    return !day?.is_active;
  }, [settings, form.date]);

  const patientOptedOut = selectedPatient?.reminders_enabled === false;
  const practiceRemindersOn = settings?.reminders_enabled ?? true;

  useEffect(() => {
    if (!open) return;
    setForm(
      createInitialAppointmentForm(defaultDate, defaultTime, user?.id, {
        duration: settings?.session_duration,
        reminder: settings?.reminders_enabled ?? true,
      }),
    );
    setSelectedPatient(null);
    setSubmitted(false);
    setAppliedSuggestion("");
    // As configurações só preenchem o padrão ao abrir; não reiniciam o formulário depois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultDate, defaultTime, user?.id]);

  function choosePatient(patientId: number | undefined, patient?: SelectedPatient) {
    setSelectedPatient(patientId && patient ? patient : null);
    setForm((current) => {
      if (!patientId || !patient) return { ...current, patient: "" };
      return {
        ...current,
        patient: String(patientId),
        therapist:
          user?.role === "therapist"
            ? String(user.id)
            : String(patient.therapist || current.therapist),
        sessionValue:
          patient.session_value && Number(patient.session_value) > 0
            ? patient.session_value
            : current.sessionValue,
        modality:
          patient.modality === "online" || patient.modality === "hybrid"
            ? patient.modality
            : current.modality,
        // Quem pediu para não receber lembretes fica sem; os demais seguem o padrão do consultório.
        reminder: patient.reminders_enabled === false ? false : practiceRemindersOn,
      };
    });
  }

  function applySlot(value: string) {
    const slot = (slotsQuery.data ?? []).find((item) => item.start_datetime === value);
    if (!slot) return;
    const appointmentTime = appointmentTimeFromSlot(slot.start_datetime);
    setForm((current) => ({ ...current, ...appointmentTime }));
  }

  const patientError = submitted && !form.patient ? "Escolha o paciente da sessão." : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (form.recurring && recurrenceError) return;
    const payload = buildAppointmentPayload(form);
    if (!payload) return;
    createMutation.mutate(payload, { onSuccess: (created) => created && onSuccess() });
  }

  const selectedSlot = (slotsQuery.data ?? []).find((slot) => {
    const start = appointmentStart(form);
    return !Number.isNaN(start.getTime()) && new Date(slot.start_datetime).getTime() === start.getTime();
  });

  return {
    form,
    setForm,
    selectedPatient,
    choosePatient,
    patientError,
    patientOptedOut,
    professionals,
    rooms: rooms.filter((room) => room.therapist === null || String(room.therapist) === form.therapist),
    serviceTypes,
    valueSource: suggestion.data?.source,
    slots: slotsQuery.data ?? [],
    loadingSlots: slotsQuery.isFetching,
    slotsError: slotsQuery.isError,
    retrySlots: () => slotsQuery.refetch(),
    selectedSlotStart: selectedSlot?.start_datetime,
    dayOff,
    settings,
    duration,
    endTime,
    recurrenceDates,
    recurrenceError,
    showTherapistField:
      user?.role === "admin" || user?.role === "secretary",
    applySlot,
    submit,
    isSubmitting: createMutation.isPending,
  };
}
