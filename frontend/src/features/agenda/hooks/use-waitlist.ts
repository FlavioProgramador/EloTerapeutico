"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import type { AppointmentModality } from "../types";

export type WaitlistPeriod = "any" | "morning" | "afternoon" | "evening";

export interface WaitlistEntry {
  id: number;
  patient: number;
  patient_name: string;
  therapist: number | null;
  therapist_name: string;
  /** 0 = segunda ... 6 = domingo. Vazio: qualquer dia. */
  weekdays: number[];
  period: WaitlistPeriod;
  period_display: string;
  modality: "" | AppointmentModality;
  modality_display: string;
  notes: string;
  status: "waiting" | "scheduled" | "removed";
  status_display: string;
  appointment: number | null;
  last_offer: {
    id: number;
    status: "pending" | "accepted" | "declined" | "taken" | "cancelled";
    status_display: string;
    start_time: string;
    created_at: string;
  } | null;
  created_at: string;
}

export interface WaitlistEntryInput {
  patient: number;
  therapist: number | null;
  weekdays: number[];
  period: WaitlistPeriod;
  modality: "" | AppointmentModality;
  notes: string;
}

export interface OpenSlot {
  start_time: string;
  end_time: string;
  therapist: number;
  modality?: string;
  session_value?: string;
}

export interface OfferResult {
  id: number;
  status: string;
  link: string;
  email_sent: boolean;
  patient_phone: string;
}

const KEYS = {
  list: ["agenda", "waitlist"] as const,
  matches: (slot: OpenSlot | null) => ["agenda", "waitlist", "matches", slot] as const,
};

export const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"] as const;

export function useWaitlist() {
  return useQuery({
    queryKey: KEYS.list,
    queryFn: async () =>
      (await api.get<{ results: WaitlistEntry[] }>("scheduling/waitlist/?page_size=100")).data.results,
  });
}

export function useWaitlistMatches(slot: OpenSlot | null) {
  return useQuery({
    queryKey: KEYS.matches(slot),
    enabled: Boolean(slot),
    queryFn: async () => {
      const params = new URLSearchParams({
        start_time: slot!.start_time,
        end_time: slot!.end_time,
        therapist: String(slot!.therapist),
        modality: slot!.modality ?? "",
      });
      return (await api.get<{ results: WaitlistEntry[] }>(`scheduling/waitlist/matches/?${params}`)).data.results;
    },
  });
}

export function useSaveWaitlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: WaitlistEntryInput }) =>
      id
        ? (await api.patch<WaitlistEntry>(`scheduling/waitlist/${id}/`, data)).data
        : (await api.post<WaitlistEntry>("scheduling/waitlist/", data)).data,
    onSuccess: (_, { id }) => {
      toast.success(id ? "Preferências atualizadas" : "Paciente na lista de espera");
      void queryClient.invalidateQueries({ queryKey: KEYS.list });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")),
  });
}

export function useRemoveWaitlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => api.delete(`scheduling/waitlist/${id}/`),
    onSuccess: () => {
      toast.success("Removido da lista de espera");
      void queryClient.invalidateQueries({ queryKey: KEYS.list });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível remover.")),
  });
}

export function useOfferSlot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ entryId, slot }: { entryId: number; slot: OpenSlot }) =>
      (await api.post<OfferResult>(`scheduling/waitlist/${entryId}/offer/`, slot)).data,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: KEYS.list }),
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível oferecer a vaga.")),
  });
}

/** "Ter e Qui · Noite · com Ana · Online", em linguagem de recepção. */
export function describePreferences(entry: Pick<WaitlistEntry, "weekdays" | "period" | "period_display" | "therapist_name" | "modality" | "modality_display">) {
  const parts = [
    entry.weekdays.length ? entry.weekdays.map((day) => WEEKDAYS[day]).join(", ") : "Qualquer dia",
    entry.period === "any" ? "qualquer horário" : entry.period_display.toLowerCase(),
  ];
  if (entry.therapist_name) parts.push(`com ${entry.therapist_name}`);
  if (entry.modality) parts.push(entry.modality_display.toLowerCase());
  return parts.join(" · ");
}
