import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { settingsService } from "./settings.service";
import type { PaymentDetails, PracticeSettings, SettingsProfile, WorkingHour } from "./types";

export const settingsKeys = {
  profile: ["settings", "profile"] as const,
  practice: ["settings", "practice"] as const,
  payment: ["settings", "payment"] as const,
  organization: (organizationId: string | undefined) => ["settings", "organization", organizationId] as const,
  workingHours: ["settings", "working-hours"] as const,
  sessions: ["settings", "sessions"] as const,
  members: (organizationId: string | undefined) => ["settings", "members", organizationId] as const,
  invitations: (organizationId: string | undefined) => ["settings", "invitations", organizationId] as const,
};

export function useSettingsProfile() {
  return useQuery({ queryKey: settingsKeys.profile, queryFn: settingsService.profile });
}

export function usePracticeSettings() {
  return useQuery({ queryKey: settingsKeys.practice, queryFn: settingsService.practice });
}

export function usePaymentDetails(enabled: boolean) {
  return useQuery({
    queryKey: settingsKeys.payment,
    queryFn: settingsService.payment,
    enabled,
    // Dados bancários: não ficam guardados no cache depois que a tela fecha.
    gcTime: 0,
    staleTime: 0,
  });
}

export function useOrganizationAttendance(organizationId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: settingsKeys.organization(organizationId),
    queryFn: () => settingsService.organizationSettings(organizationId as string),
    enabled: Boolean(organizationId) && enabled,
  });
}

export function useWorkingHours() {
  return useQuery({ queryKey: settingsKeys.workingHours, queryFn: settingsService.workingHours });
}

export function useAuthSessions() {
  return useQuery({ queryKey: settingsKeys.sessions, queryFn: settingsService.sessions });
}

export function useUpdateSettingsProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.updateProfile,
    onSuccess: (data: SettingsProfile) => client.setQueryData(settingsKeys.profile, data),
  });
}

export function useAvatarMutations() {
  const client = useQueryClient();
  const upload = useMutation({
    mutationFn: settingsService.uploadAvatar,
    onSuccess: (data: SettingsProfile) =>
      client.setQueryData<SettingsProfile>(settingsKeys.profile, (current) =>
        current ? { ...current, has_avatar: data.has_avatar, avatar_version: data.avatar_version } : data,
      ),
  });
  const remove = useMutation({
    mutationFn: settingsService.removeAvatar,
    onSuccess: () =>
      client.setQueryData<SettingsProfile>(settingsKeys.profile, (current) =>
        current ? { ...current, has_avatar: false, avatar_version: "" } : current,
      ),
  });
  return { upload, remove };
}

export function useUpdatePracticeSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.updatePractice,
    onSuccess: (data: PracticeSettings) => {
      client.setQueryData(settingsKeys.practice, data);
      client.setQueryData<SettingsProfile>(settingsKeys.profile, (current) =>
        current ? { ...current, clinic_name: data.clinic_name } : current,
      );
      // O nome do consultório também aparece no seletor de organização.
      void client.invalidateQueries({ queryKey: ["organization-context"] });
    },
  });
}

export function useLogoMutations() {
  const client = useQueryClient();
  const upload = useMutation({
    mutationFn: settingsService.uploadLogo,
    onSuccess: (data: PracticeSettings) =>
      client.setQueryData<PracticeSettings>(settingsKeys.practice, (current) =>
        current ? { ...current, has_logo: data.has_logo, logo_version: data.logo_version } : data,
      ),
  });
  const remove = useMutation({
    mutationFn: settingsService.removeLogo,
    onSuccess: () =>
      client.setQueryData<PracticeSettings>(settingsKeys.practice, (current) =>
        current ? { ...current, has_logo: false, logo_version: "" } : current,
      ),
  });
  return { upload, remove };
}

export function useUpdatePaymentDetails() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.updatePayment,
    onSuccess: (data: PaymentDetails) => client.setQueryData(settingsKeys.payment, data),
  });
}

export function useSaveWorkingHours() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (items: Array<Omit<WorkingHour, "weekday_display">>) =>
      Promise.all(items.map((item) => settingsService.saveWorkingHour(item))),
    onSuccess: () => client.invalidateQueries({ queryKey: settingsKeys.workingHours }),
  });
}

export function useRevokeSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.revokeSession,
    onSuccess: () => client.invalidateQueries({ queryKey: settingsKeys.sessions }),
  });
}

export function useRevokeOtherSessions() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.revokeOtherSessions,
    onSuccess: () => client.invalidateQueries({ queryKey: settingsKeys.sessions }),
  });
}
