import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

import type { BrandingConfig, Variables } from "./document-branding-rules";

export interface Branding {
  config: BrandingConfig;
  defaults: BrandingConfig;
  is_active: boolean;
  has_own_logo: boolean;
  own_logo_version: string;
  has_clinic_logo: boolean;
  variables: Variables;
  header_variables: string[];
  footer_variables: string[];
  can_manage: boolean;
}

const key = (organizationId?: string) => ["settings", "document-branding", organizationId] as const;

export function useDocumentBranding() {
  const id = useOrganization().activeOrganization?.id;
  return useQuery({
    queryKey: key(id),
    queryFn: async () => (await api.get<Branding>("documents/branding/")).data,
    enabled: Boolean(id),
  });
}

export const ownLogoUrl = (version: string) => `/api/backend/documents/branding/logo/?v=${encodeURIComponent(version)}`;

export function useDocumentBrandingActions() {
  const id = useOrganization().activeOrganization?.id;
  const client = useQueryClient();
  const store = (data: Branding) => client.setQueryData(key(id), data);
  const save = useMutation({
    mutationFn: async (config: BrandingConfig) => (await api.put<Branding>("documents/branding/", { config })).data,
    onSuccess: store,
  });
  const reset = useMutation({
    mutationFn: async () => (await api.delete<Branding>("documents/branding/")).data,
    onSuccess: store,
  });
  /** Só a logo: o que está sendo editado na tela não é perdido. */
  const storeLogo = (patch: Pick<Branding, "has_own_logo" | "own_logo_version">) =>
    client.setQueryData<Branding>(key(id), (current) => (current ? { ...current, ...patch } : current));
  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return (await api.post<Branding>("documents/branding/logo/", form)).data;
    },
    onSuccess: ({ has_own_logo, own_logo_version }) => storeLogo({ has_own_logo, own_logo_version }),
  });
  const removeLogo = useMutation({
    mutationFn: async () => {
      await api.delete("documents/branding/logo/");
    },
    onSuccess: () => storeLogo({ has_own_logo: false, own_logo_version: "" }),
  });
  const preview = useMutation({
    mutationFn: async (config: BrandingConfig) =>
      (await api.post<Blob>("documents/branding/preview/", { config }, { responseType: "blob" })).data,
  });
  return { save, reset, uploadLogo, removeLogo, preview };
}
