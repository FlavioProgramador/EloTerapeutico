import { api } from "@/lib/api";
import type { OrganizationMembership, MembershipRole } from "@/features/organizations/types";
import type {
  AuthSessionItem,
  OrganizationAttendanceSettings,
  PaymentDetails,
  PracticeSettings,
  SettingsProfile,
  TeamInvitation,
  WorkingHour,
} from "./types";

type ProfilePayload = Partial<Omit<SettingsProfile, "id" | "email" | "role" | "capabilities" | "has_avatar" | "avatar_version">>;
type PracticePayload = Partial<Omit<PracticeSettings, "has_logo" | "logo_version" | "updated_at">>;

function imageForm(file: File) {
  const form = new FormData();
  form.append("file", file);
  return form;
}

export const settingsService = {
  async profile() {
    const { data } = await api.get<SettingsProfile>("auth/me/");
    return data;
  },
  async updateProfile(payload: ProfilePayload) {
    const { data } = await api.patch<SettingsProfile>("auth/me/", payload);
    return data;
  },
  async uploadAvatar(file: File) {
    const { data } = await api.post<SettingsProfile>("auth/me/avatar/", imageForm(file));
    return data;
  },
  async removeAvatar() {
    await api.delete("auth/me/avatar/");
  },
  async practice() {
    const { data } = await api.get<PracticeSettings>("auth/settings/");
    return data;
  },
  async updatePractice(payload: PracticePayload) {
    const { data } = await api.patch<PracticeSettings>("auth/settings/", payload);
    return data;
  },
  async uploadLogo(file: File) {
    const { data } = await api.post<PracticeSettings>("auth/settings/logo/", imageForm(file));
    return data;
  },
  async removeLogo() {
    await api.delete("auth/settings/logo/");
  },
  async payment() {
    const { data } = await api.get<PaymentDetails>("auth/settings/payment/");
    return data;
  },
  async updatePayment(payload: Partial<PaymentDetails>) {
    const { data } = await api.patch<PaymentDetails>("auth/settings/payment/", payload);
    return data;
  },
  async organizationSettings(organizationId: string) {
    const { data } = await api.get<OrganizationAttendanceSettings>(`organizations/${organizationId}/settings/`);
    return data;
  },
  async updateOrganizationSettings(organizationId: string, payload: { allow_telemedicine: boolean }) {
    const { data } = await api.patch<OrganizationAttendanceSettings>(
      `organizations/${organizationId}/settings/`,
      payload,
    );
    return data;
  },
  async workingHours() {
    const { data } = await api.get<WorkingHour[] | { results: WorkingHour[] }>("auth/working-hours/");
    return Array.isArray(data) ? data : data.results;
  },
  async saveWorkingHour(input: Omit<WorkingHour, "id" | "weekday_display"> & { id?: number }) {
    const payload = {
      weekday: input.weekday,
      start_time: input.start_time,
      end_time: input.end_time,
      is_active: input.is_active,
    };
    if (input.id) {
      const { data } = await api.patch<WorkingHour>(`auth/working-hours/${input.id}/`, payload);
      return data;
    }
    const { data } = await api.post<WorkingHour>("auth/working-hours/", payload);
    return data;
  },
  async sessions() {
    const { data } = await api.get<AuthSessionItem[]>("auth/sessions/");
    return data;
  },
  async revokeSession(publicId: string) {
    await api.post(`auth/sessions/${publicId}/revoke/`, {});
  },
  async revokeOtherSessions() {
    const { data } = await api.post<{ revoked_sessions: number }>("auth/sessions/revoke-others/", {});
    return data;
  },
  async changePassword(payload: { current_password: string; new_password: string; new_password_confirm: string }) {
    const { data } = await api.post<{ message: string }>("auth/password/change/", payload);
    return data;
  },
  async members(organizationId: string) {
    const { data } = await api.get<OrganizationMembership[]>(`organizations/${organizationId}/members/`);
    return data;
  },
  async updateMember(organizationId: string, membershipId: string, role: MembershipRole) {
    const { data } = await api.patch<OrganizationMembership>(
      `organizations/${organizationId}/members/${membershipId}/`,
      { role },
    );
    return data;
  },
  async removeMember(organizationId: string, membershipId: string) {
    await api.delete(`organizations/${organizationId}/members/${membershipId}/`);
  },
  async invitations(organizationId: string) {
    const { data } = await api.get<TeamInvitation[]>(`organizations/${organizationId}/invitations/`);
    return data;
  },
  async invite(organizationId: string, payload: { email: string; role: MembershipRole }) {
    const { data } = await api.post<TeamInvitation>(`organizations/${organizationId}/invitations/`, payload);
    return data;
  },
  async invitationAction(organizationId: string, invitationId: string, action: "resend" | "revoke") {
    const { data } = await api.post<TeamInvitation>(
      `organizations/${organizationId}/invitations/${invitationId}/${action}/`,
      {},
    );
    return data;
  },
};
