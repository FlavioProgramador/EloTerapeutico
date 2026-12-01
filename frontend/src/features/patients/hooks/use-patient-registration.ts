"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";

import { patientsService } from "../services/patients.service";

export const registrationKeys = {
  status: (id: number) => ["patients", id, "registration-status"] as const,
  review: (id: number) => ["patients", id, "registration-review"] as const,
};

/** Mensagem legível de um erro da API (o cliente já normaliza `detail`). */
export function registrationErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const detail = (error.response?.data as { detail?: unknown } | undefined)
      ?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return fallback;
}

export function useRegistrationStatus(patientId: number | undefined, enabled = true) {
  return useQuery({
    queryKey: registrationKeys.status(patientId ?? 0),
    queryFn: () => patientsService.registrationStatus(patientId as number),
    enabled: Boolean(patientId) && enabled,
    staleTime: 15_000,
  });
}

export function useCreateRegistrationLink(patientId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => patientsService.createRegistrationLink(patientId),
    onSuccess: (data) => {
      queryClient.setQueryData(registrationKeys.status(patientId), data.status);
    },
  });
}

export function useSendRegistrationEmail(patientId: number) {
  return useMutation({
    mutationFn: (token: string) =>
      patientsService.sendRegistrationLinkEmail(patientId, token),
  });
}

export function useRegistrationReview(patientId: number, enabled: boolean) {
  return useQuery({
    queryKey: registrationKeys.review(patientId),
    queryFn: () => patientsService.registrationSubmission(patientId),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useReviewRegistration(patientId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      submissionId,
      decision,
    }: {
      submissionId: number;
      decision: "apply" | "discard";
    }) =>
      patientsService.reviewRegistrationSubmission(
        patientId,
        submissionId,
        decision,
      ),
    onSuccess: (status) => {
      queryClient.setQueryData(registrationKeys.status(patientId), status);
      queryClient.removeQueries({ queryKey: registrationKeys.review(patientId) });
      void queryClient.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}
