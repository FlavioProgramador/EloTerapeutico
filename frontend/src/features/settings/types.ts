export interface SettingsCapabilities {
  manage_finances: boolean;
  manage_organization: boolean;
  manage_organization_settings: boolean;
}

export interface AddressValue {
  zip_code?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
}

export type SessionModality = "in_person" | "online" | "hybrid";

export interface SettingsProfile {
  id: number;
  email: string;
  full_name: string;
  display_name: string;
  profession: string;
  role: "therapist" | "secretary" | "admin";
  specialty: string;
  council_type: string;
  crp_number: string;
  therapeutic_approach: string;
  bio: string;
  phone: string;
  has_avatar: boolean;
  avatar_version: string;
  clinic_name: string;
  professional_address: AddressValue;
  default_session_duration: number;
  default_session_value: string;
  default_modality: SessionModality;
  timezone: string;
  language: string;
  date_format: string;
  time_format: string;
  date_joined: string;
  last_login: string | null;
  email_verified?: boolean;
  capabilities: SettingsCapabilities;
}

export interface PracticeSettings {
  trade_name: string;
  document: string;
  phone: string;
  email: string;
  address: AddressValue;
  timezone: string;
  currency: string;
  appointment_interval_minutes: number;
  minimum_booking_notice_hours: number;
  cancellation_notice_hours: number;
  allow_overbooking: boolean;
  consider_holidays: boolean;
  reminders_enabled: boolean;
  reminder_minutes: number;
  internal_communications_enabled: boolean;
  message_preview_enabled: boolean;
  auto_mark_read: boolean;
  mentions_enabled: boolean;
  notify_mentions: boolean;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  communication_policy: string;
  updated_at: string;
  clinic_name: string;
  has_logo: boolean;
  logo_version: string;
  cancellation_policy: string;
  no_show_policy: string;
  charge_late_cancellation: boolean;
  late_cancellation_fee_percent: number;
  charge_no_show: boolean;
  no_show_fee_percent: number;
}

export type PixKeyType = "" | "cpf" | "cnpj" | "email" | "phone" | "random";
export type BankAccountType = "" | "checking" | "savings" | "payment";

export interface PaymentDetails {
  pix_key_type: PixKeyType;
  pix_key: string;
  bank_code: string;
  bank_name: string;
  bank_agency: string;
  bank_account: string;
  bank_account_type: BankAccountType;
  account_holder_name: string;
  account_holder_document: string;
  payment_instructions: string;
}

export interface OrganizationAttendanceSettings {
  allow_telemedicine: boolean;
  auto_offer_waitlist: boolean;
  telemedicine_available: boolean;
  telemedicine_unavailable_reason: string;
}

export interface TeamSecurity {
  /** A clínica exige a verificação em duas etapas de quem acessa prontuário. */
  require_mfa: boolean;
  own_mfa_enabled: boolean;
  members_without_mfa: number;
}

export interface WorkingHour {
  id: number;
  weekday: number;
  weekday_display: string;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

export interface AuthSessionItem {
  public_id: string;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: import("@/features/organizations/types").MembershipRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  invited_by_name: string | null;
  created_at: string;
}
