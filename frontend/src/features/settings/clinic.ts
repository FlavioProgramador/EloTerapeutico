import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

import type { AddressValue, PaymentDetails } from "./types";

export interface OpeningHour {
  weekday: number;
  start: string;
  end: string;
}

export type TaxRegime = "" | "individual" | "mei" | "simples" | "presumed" | "real";

export interface Clinic {
  name: string;
  legal_name: string;
  document: string;
  email: string;
  phone: string;
  timezone: string;
  address: AddressValue;
  tax_regime: TaxRegime;
  municipal_registration: string;
  state_registration: string;
  cnae: string;
  ibge_city_code: string;
  opening_hours: OpeningHour[];
  grid_minutes: number;
  day_start: string;
  day_end: string;
  alert_conflicts: boolean;
  has_logo: boolean;
  logo_version: string;
  has_bank: boolean;
  can_manage: boolean;
  can_view_bank: boolean;
  can_manage_bank: boolean;
  can_practice: boolean;
}

export interface ClinicProfessional {
  council_type: string;
  crp_number: string;
  council_region: string;
  cpf: string;
}

export interface Holiday {
  id: number;
  name: string;
  date: string;
  repeats_yearly: boolean;
  alert_on_booking: boolean;
  is_closed: boolean;
}

export type HolidayInput = Omit<Holiday, "id">;

const keys = {
  clinic: (id?: string) => ["settings", "clinic", id] as const,
  bank: (id?: string) => ["settings", "clinic-bank", id] as const,
  professional: (id?: string) => ["settings", "clinic-professional", id] as const,
  holidays: (id?: string) => ["settings", "holidays", id] as const,
};

function useOrganizationId() {
  return useOrganization().activeOrganization?.id;
}

export function useClinic() {
  const id = useOrganizationId();
  return useQuery({
    queryKey: keys.clinic(id),
    queryFn: async () => (await api.get<Clinic>(`organizations/${id}/clinic/`)).data,
    enabled: Boolean(id),
  });
}

/** Dados da clínica mudam o seletor de organização, a agenda e os horários livres. */
function useRefreshAfterClinic() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["organization-context"] });
    void client.invalidateQueries({ queryKey: ["agenda"] });
  };
}

export function useUpdateClinic() {
  const id = useOrganizationId();
  const client = useQueryClient();
  const refresh = useRefreshAfterClinic();
  return useMutation({
    mutationFn: async (payload: Partial<Clinic>) => (await api.patch<Clinic>(`organizations/${id}/clinic/`, payload)).data,
    onSuccess: (data) => {
      client.setQueryData(keys.clinic(id), data);
      refresh();
    },
  });
}

export function useClinicLogo() {
  const id = useOrganizationId();
  const client = useQueryClient();
  const reload = () => client.invalidateQueries({ queryKey: keys.clinic(id) });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append("file", file);
      await api.post(`organizations/${id}/clinic/logo/`, form);
    },
    onSuccess: reload,
  });
  const remove = useMutation({
    mutationFn: async () => {
      await api.delete(`organizations/${id}/clinic/logo/`);
    },
    onSuccess: reload,
  });
  const url = (version: string) => `/api/backend/organizations/${id}/clinic/logo/?v=${encodeURIComponent(version)}`;
  return { upload, remove, url };
}

export function useClinicBank(enabled: boolean) {
  const id = useOrganizationId();
  return useQuery({
    queryKey: keys.bank(id),
    queryFn: async () => (await api.get<PaymentDetails>(`organizations/${id}/clinic/bank/`)).data,
    enabled: Boolean(id) && enabled,
    // Dados bancários não ficam no cache depois que a tela fecha.
    gcTime: 0,
    staleTime: 0,
  });
}

export function useUpdateClinicBank() {
  const id = useOrganizationId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: PaymentDetails) =>
      (await api.patch<PaymentDetails>(`organizations/${id}/clinic/bank/`, payload)).data,
    onSuccess: (data) => {
      client.setQueryData(keys.bank(id), data);
      void client.invalidateQueries({ queryKey: keys.clinic(id) });
    },
  });
}

export function useClinicProfessional(enabled: boolean) {
  const id = useOrganizationId();
  return useQuery({
    queryKey: keys.professional(id),
    queryFn: async () => (await api.get<ClinicProfessional>(`organizations/${id}/clinic/professional/`)).data,
    enabled: Boolean(id) && enabled,
  });
}

export function useUpdateClinicProfessional() {
  const id = useOrganizationId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ClinicProfessional) =>
      (await api.patch<ClinicProfessional>(`organizations/${id}/clinic/professional/`, payload)).data,
    onSuccess: (data) => {
      client.setQueryData(keys.professional(id), data);
      void client.invalidateQueries({ queryKey: ["settings", "profile"] });
    },
  });
}

export function useHolidays() {
  const id = useOrganizationId();
  return useQuery({
    queryKey: keys.holidays(id),
    queryFn: async () => (await api.get<Holiday[]>(`organizations/${id}/holidays/`)).data,
    enabled: Boolean(id),
  });
}

export function useHolidayMutations() {
  const id = useOrganizationId();
  const client = useQueryClient();
  const onSuccess = () => {
    void client.invalidateQueries({ queryKey: ["agenda"] });
    return client.invalidateQueries({ queryKey: keys.holidays(id) });
  };
  const save = useMutation({
    mutationFn: async ({ holidayId, data }: { holidayId?: number; data: Partial<HolidayInput> }) =>
      holidayId
        ? (await api.patch<Holiday>(`organizations/${id}/holidays/${holidayId}/`, data)).data
        : (await api.post<Holiday>(`organizations/${id}/holidays/`, data)).data,
    onSuccess,
  });
  const remove = useMutation({
    mutationFn: async (holidayId: number) => {
      await api.delete(`organizations/${id}/holidays/${holidayId}/`);
    },
    onSuccess,
  });
  const national = useMutation({
    mutationFn: async () => (await api.post<{ created: number }>(`organizations/${id}/holidays/national/`, {})).data,
    onSuccess,
  });
  return { save, remove, national };
}
