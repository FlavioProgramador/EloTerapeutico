import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

export interface BookingPageSettings {
  is_enabled: boolean;
  slug: string;
  confirmation: "professional" | "manual" | "automatic";
  require_verification: boolean;
  require_cpf: boolean;
  min_notice_hours: number | null;
  max_days_ahead: number | null;
  primary_color: string;
  secondary_color: string;
  welcome: string;
  description: string;
  policy: string;
  show_contact: boolean;
  show_price: boolean;
  faq: Array<{ question: string; answer: string }>;
}

export interface BookingPage extends BookingPageSettings {
  default_slug: string;
  public_path: string;
  has_logo: boolean;
  has_clinic_logo: boolean;
  has_banner: boolean;
  image_version: string;
  otp_ready: boolean;
  professionals: Array<{ id: number; name: string; is_open: boolean; is_listed: boolean }>;
  can_manage: boolean;
}

export type BookingImage = "logo" | "banner";

const key = (organizationId?: string) => ["settings", "booking-page", organizationId] as const;

export function useBookingPage() {
  const id = useOrganization().activeOrganization?.id;
  return useQuery({
    queryKey: key(id),
    queryFn: async () => (await api.get<BookingPage>("scheduling/booking-page/")).data,
    enabled: Boolean(id),
  });
}

export const bookingImageUrl = (kind: BookingImage, version: string) =>
  `/api/backend/scheduling/booking-page/images/${kind}/?v=${encodeURIComponent(version)}`;

export function useBookingPageActions() {
  const id = useOrganization().activeOrganization?.id;
  const client = useQueryClient();
  const store = (data: BookingPage) => {
    client.setQueryData(key(id), data);
    void client.invalidateQueries({ queryKey: ["agenda", "online-booking"] });
  };
  const save = useMutation({
    mutationFn: async (payload: Partial<BookingPageSettings>) =>
      (await api.patch<BookingPage>("scheduling/booking-page/", payload)).data,
    onSuccess: store,
  });
  const list = useMutation({
    mutationFn: async (payload: { therapist: number; listed: boolean }) =>
      (await api.post<BookingPage>("scheduling/booking-page/professionals/", payload)).data,
    onSuccess: store,
  });
  const upload = useMutation({
    mutationFn: async ({ kind, file }: { kind: BookingImage; file: File }) => {
      const form = new FormData();
      form.append("file", file);
      return (await api.post<BookingPage>(`scheduling/booking-page/images/${kind}/`, form)).data;
    },
    onSuccess: store,
  });
  const remove = useMutation({
    mutationFn: async (kind: BookingImage) =>
      (await api.delete<BookingPage>(`scheduling/booking-page/images/${kind}/`)).data,
    onSuccess: store,
  });
  return { save, list, upload, remove };
}
