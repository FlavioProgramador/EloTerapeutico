import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

import type { PaymentDetails } from "./types";

export interface CatalogItem {
  id: number;
  name: string;
  is_active: boolean;
  is_system?: boolean;
}

export interface ServiceType extends CatalogItem {
  kind: string;
  duration_minutes: number;
  default_value: string | null;
}

export interface InsurancePrice {
  service_type: number;
  amount: string;
}

export interface HealthInsurance extends CatalogItem {
  prices: InsurancePrice[];
}

export interface ClinicRoom extends CatalogItem {
  /** Nulo: sala da clínica, usada por toda a equipe. */
  therapist: number | null;
  therapist_name: string;
  location: string;
  color: string;
  is_virtual: boolean;
}

export interface ExpenseCategory extends CatalogItem {
  description: string;
  color: string;
  kind: string;
}

export interface Supplier extends CatalogItem {
  document: string;
  email: string;
  phone: string;
  contact_name: string;
  notes: string;
  category: number | null;
  category_name: string;
  has_bank: boolean;
}

type CatalogName = keyof CatalogTypes;

interface CatalogTypes {
  serviceTypes: ServiceType;
  insurances: HealthInsurance;
  rooms: ClinicRoom;
  categories: ExpenseCategory;
  suppliers: Supplier;
}

interface CatalogClient<T> {
  list: () => Promise<T[]>;
  create: (data: Partial<T>) => Promise<T>;
  update: (id: number, data: Partial<T>) => Promise<T>;
  remove: (id: number) => Promise<{ deactivated: boolean }>;
}

// Rotas literais: o verificador do contrato confere cada chamada com o backend.
const clients: { [N in CatalogName]: CatalogClient<CatalogTypes[N]> } = {
  serviceTypes: {
    list: async () => (await api.get<ServiceType[]>("scheduling/service-types/")).data,
    create: async (data) => (await api.post<ServiceType>("scheduling/service-types/", data)).data,
    update: async (id, data) => (await api.patch<ServiceType>(`scheduling/service-types/${id}/`, data)).data,
    remove: async (id) => (await api.delete<{ deactivated: boolean }>(`scheduling/service-types/${id}/`)).data,
  },
  insurances: {
    list: async () => (await api.get<HealthInsurance[]>("scheduling/insurances/")).data,
    create: async (data) => (await api.post<HealthInsurance>("scheduling/insurances/", data)).data,
    update: async (id, data) => (await api.patch<HealthInsurance>(`scheduling/insurances/${id}/`, data)).data,
    remove: async (id) => (await api.delete<{ deactivated: boolean }>(`scheduling/insurances/${id}/`)).data,
  },
  rooms: {
    list: async () => (await api.get<ClinicRoom[]>("scheduling/rooms/")).data,
    create: async (data) => (await api.post<ClinicRoom>("scheduling/rooms/", data)).data,
    update: async (id, data) => (await api.patch<ClinicRoom>(`scheduling/rooms/${id}/`, data)).data,
    remove: async (id) => (await api.delete<{ deactivated: boolean }>(`scheduling/rooms/${id}/`)).data,
  },
  categories: {
    list: async () => (await api.get<ExpenseCategory[]>("finances/expense-categories/")).data,
    create: async (data) => (await api.post<ExpenseCategory>("finances/expense-categories/", data)).data,
    update: async (id, data) => (await api.patch<ExpenseCategory>(`finances/expense-categories/${id}/`, data)).data,
    remove: async (id) => (await api.delete<{ deactivated: boolean }>(`finances/expense-categories/${id}/`)).data,
  },
  suppliers: {
    list: async () => (await api.get<Supplier[]>("finances/suppliers/")).data,
    create: async (data) => (await api.post<Supplier>("finances/suppliers/", data)).data,
    update: async (id, data) => (await api.patch<Supplier>(`finances/suppliers/${id}/`, data)).data,
    remove: async (id) => (await api.delete<{ deactivated: boolean }>(`finances/suppliers/${id}/`)).data,
  },
};

const catalogKey = (name: CatalogName, organizationId?: string) => ["catalog", organizationId, name] as const;

export function useCatalog<N extends CatalogName>(name: N, enabled = true) {
  const organizationId = useOrganization().activeOrganization?.id;
  return useQuery({
    queryKey: catalogKey(name, organizationId),
    queryFn: () => clients[name].list(),
    enabled: Boolean(organizationId) && enabled,
    staleTime: 60_000,
  });
}

export function useCatalogMutations<N extends CatalogName>(name: N) {
  const client = useQueryClient();
  const refresh = () => {
    // Renomear ou desativar um cadastro aparece na agenda, nos pacientes e no financeiro.
    void client.invalidateQueries({ queryKey: ["agenda"] });
    void client.invalidateQueries({ queryKey: ["patients"] });
    return client.invalidateQueries({ queryKey: ["catalog"] });
  };
  const save = useMutation({
    mutationFn: ({ id, data }: { id?: number; data: Partial<CatalogTypes[N]> }) =>
      id ? clients[name].update(id, data) : clients[name].create(data),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: number) => clients[name].remove(id),
    onSuccess: refresh,
  });
  return { save, remove };
}

export function useSupplierBank(supplierId: number, enabled: boolean) {
  return useQuery({
    queryKey: ["supplier-bank", supplierId],
    queryFn: async () => (await api.get<PaymentDetails>(`finances/suppliers/${supplierId}/bank/`)).data,
    enabled,
    // Dados bancários não ficam no cache depois que a tela fecha.
    gcTime: 0,
    staleTime: 0,
  });
}

export function useUpdateSupplierBank(supplierId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: PaymentDetails) =>
      (await api.patch<PaymentDetails>(`finances/suppliers/${supplierId}/bank/`, payload)).data,
    onSuccess: () => client.invalidateQueries({ queryKey: ["catalog"] }),
  });
}

export interface BookingSuggestion {
  duration_minutes: number | null;
  value: string | null;
  source: "insurance" | "patient" | "service_type" | "default" | null;
}

export function useBookingSuggestion(params: { patient: string; service_type: string; therapist: string }, enabled: boolean) {
  return useQuery({
    queryKey: ["agenda", "booking-suggestion", params],
    queryFn: async () => (await api.get<BookingSuggestion>("scheduling/booking-suggestion/", { params })).data,
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}
