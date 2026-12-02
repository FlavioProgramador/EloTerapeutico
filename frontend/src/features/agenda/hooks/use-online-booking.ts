"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import type { AppointmentModality } from "../types";

export interface BookingWindow {
  /** 0 = segunda ... 6 = domingo. */
  weekday: number;
  start_time: string;
  end_time: string;
}

export interface OnlineBookingProfile {
  public_id: string | null;
  is_enabled: boolean;
  confirmation_mode: "manual" | "automatic";
  session_minutes: number;
  buffer_minutes: number;
  min_notice_hours: number;
  max_days_ahead: number;
  offer_in_person: boolean;
  offer_online: boolean;
  intro: string;
  windows: BookingWindow[];
  can_offer: boolean;
  public_path: string;
  public_profile: PublicProfile;
  /** O usuário tem foto no perfil (Configurações, Minha conta). */
  has_photo: boolean;
}

/** O que aparece na página pública quando ``is_public`` está ligado. */
export interface PublicProfile {
  is_public: boolean;
  professional_title: string;
  council_type: string;
  council_region: string;
  council_number: string;
  specialties: string[];
  bio: string;
}

export type OnlineBookingProfileInput = Omit<OnlineBookingProfile, "public_id" | "can_offer" | "public_path" | "has_photo">;

export interface OnlineBookingInterest {
  id: number;
  therapist: number;
  therapist_name: string;
  full_name: string;
  email: string;
  phone: string;
  period: "any" | "morning" | "afternoon" | "evening";
  period_display: string;
  modality: AppointmentModality | "";
  status: "waiting" | "notified" | "removed";
  status_display: string;
  notified_at: string | null;
  created_at: string;
}

export interface OnlineBookingRequest {
  id: number;
  therapist: number;
  therapist_name: string;
  start_time: string;
  end_time: string;
  modality: AppointmentModality;
  modality_display: string;
  full_name: string;
  email: string;
  phone: string;
  message: string;
  phone_verified: boolean;
  patient: number | null;
  is_known_patient: boolean;
  status: "pending" | "confirmed" | "declined";
  status_display: string;
  appointment: number | null;
  decline_reason: string;
  decided_at: string | null;
  created_at: string;
}

const KEYS = {
  profile: ["agenda", "online-booking", "profile"] as const,
  requests: (status: string) => ["agenda", "online-booking", "requests", status] as const,
  interests: ["agenda", "online-booking", "interests"] as const,
  all: ["agenda", "online-booking"] as const,
};

export function useOnlineBookingProfile() {
  return useQuery({
    queryKey: KEYS.profile,
    queryFn: async () => (await api.get<OnlineBookingProfile>("scheduling/online-booking/profile/")).data,
  });
}

export function useSaveOnlineBookingProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: OnlineBookingProfileInput) =>
      (await api.put<OnlineBookingProfile>("scheduling/online-booking/profile/", data)).data,
    onSuccess: (profile) => {
      toast.success(profile.is_enabled ? "Agendamento online salvo e aberto" : "Configuração salva");
      queryClient.setQueryData(KEYS.profile, profile);
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar a configuração.")),
  });
}

export function useOnlineBookingRequests(status: "pending" | "confirmed" | "declined") {
  return useQuery({
    queryKey: KEYS.requests(status),
    queryFn: async () =>
      (await api.get<OnlineBookingRequest[]>(`scheduling/online-booking/requests/?status=${status}`)).data,
    // Pedidos novos chegam pela página pública; a lista acompanha sem recarregar.
    refetchInterval: status === "pending" ? 60_000 : false,
  });
}

export function useDecideOnlineBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, decision, reason }: { id: number; decision: "confirm" | "decline"; reason?: string }) =>
      (
        await api.post<OnlineBookingRequest>(
          `scheduling/online-booking/requests/${id}/${decision}/`,
          decision === "decline" ? { reason: reason ?? "" } : {},
        )
      ).data,
    onSuccess: (_, { decision }) => {
      toast.success(decision === "confirm" ? "Sessão confirmada e enviada para a agenda" : "Pedido recusado");
      void queryClient.invalidateQueries({ queryKey: KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["agenda"] });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível responder o pedido.")),
  });
}

export function useOnlineBookingInterests() {
  return useQuery({
    queryKey: KEYS.interests,
    queryFn: async () =>
      (await api.get<OnlineBookingInterest[]>("scheduling/online-booking/interests/?status=waiting")).data,
  });
}

export function useRemoveOnlineBookingInterest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => api.delete(`scheduling/online-booking/interests/${id}/`),
    onSuccess: () => {
      toast.success("Pedido de aviso removido");
      void queryClient.invalidateQueries({ queryKey: KEYS.interests });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível remover o pedido.")),
  });
}
