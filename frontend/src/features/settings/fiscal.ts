import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";
import { saveBlob } from "@/lib/save-blob";

import type { ChecklistStep, InvoiceCharge } from "./fiscal-rules";

export interface FiscalSettings {
  enabled: boolean;
  service_item: string;
  national_code: string;
  municipal_code: string;
  iss_rate: string | null;
  description: string;
  checklist: ChecklistStep[];
  service_items: Array<{ code: string; label: string }>;
  can_manage: boolean;
}

export interface InvoiceMonth {
  can_manage: boolean;
  enabled: boolean;
  checklist: ChecklistStep[];
  description: string;
  charges: InvoiceCharge[];
}

export interface ReceitaSaude {
  enabled: boolean;
  occupation: string;
  occupations: Array<{ code: string; label: string }>;
  patients: Array<{ id: number; name: string; who: "patient" | "payer" }>;
  patients_total: number;
}

const useOrganizationId = () => useOrganization().activeOrganization?.id;

const settingsKey = (id?: string) => ["settings", "fiscal", id] as const;
const receitaKey = (id?: string) => ["settings", "receita-saude", id] as const;
// Um documento muda as notas do mês e o arquivo do Carnê-Leão.
const invoicesKey = ["financeiro", "invoices"] as const;
const carneLeaoKey = ["financeiro", "carne-leao"] as const;

export function useFiscalSettings() {
  const id = useOrganizationId();
  return useQuery({
    queryKey: settingsKey(id),
    queryFn: async () => (await api.get<FiscalSettings>("finances/invoices/settings/")).data,
    enabled: Boolean(id),
  });
}

export function useUpdateFiscalSettings() {
  const id = useOrganizationId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<FiscalSettings>) =>
      (await api.patch<FiscalSettings>("finances/invoices/settings/", payload)).data,
    onSuccess: (data) => {
      client.setQueryData(settingsKey(id), data);
      void client.invalidateQueries({ queryKey: invoicesKey });
      void client.invalidateQueries({ queryKey: ["clinic-setup"] });
    },
  });
}

export function useInvoiceMonth(month: string) {
  const id = useOrganizationId();
  return useQuery({
    queryKey: [...invoicesKey, id, month],
    queryFn: async () => (await api.get<InvoiceMonth>("finances/invoices/", { params: { month } })).data,
    enabled: Boolean(id),
  });
}

export function useInvoiceActions() {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: carneLeaoKey });
    return client.invalidateQueries({ queryKey: invoicesKey });
  };
  const record = useMutation({
    mutationFn: async ({ id, ...data }: { id: number; number: string; issued_on: string; link: string }) => {
      await api.put(`finances/invoices/${id}/`, data);
    },
    onSuccess: refresh,
  });
  const attach = useMutation({
    mutationFn: async ({ id, file }: { id: number; file: File }) => {
      const form = new FormData();
      form.append("file", file);
      await api.post(`finances/invoices/${id}/file/`, form);
    },
    onSuccess: refresh,
  });
  const undo = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`finances/invoices/${id}/`);
    },
    onSuccess: refresh,
  });
  const file = useMutation({
    mutationFn: async (id: number) => {
      const response = await api.get<Blob>(`finances/invoices/${id}/file/`, { responseType: "blob" });
      saveBlob(response.data, `nota-${id}.pdf`);
    },
  });
  const spreadsheet = useMutation({
    mutationFn: async (month: string) => {
      const response = await api.get<Blob>("finances/invoices/export/", { params: { month }, responseType: "blob" });
      saveBlob(response.data, `notas-${month}.csv`);
    },
  });
  return { record, attach, undo, file, spreadsheet };
}

export function useReceitaSaude(enabled = true) {
  const id = useOrganizationId();
  return useQuery({
    queryKey: receitaKey(id),
    queryFn: async () => (await api.get<ReceitaSaude>("finances/receita-saude/")).data,
    enabled: Boolean(id) && enabled,
  });
}

export function useUpdateReceitaSaude() {
  const id = useOrganizationId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<Pick<ReceitaSaude, "enabled" | "occupation">>) =>
      (await api.patch<ReceitaSaude>("finances/receita-saude/", payload)).data,
    onSuccess: (data) => {
      client.setQueryData(receitaKey(id), data);
      void client.invalidateQueries({ queryKey: carneLeaoKey });
    },
  });
}

export interface Closure {
  pending: boolean;
  requested_at: string | null;
  effective_at: string | null;
  renewal_canceled: boolean;
  grace_days: number;
  requires_password: boolean;
}

const closureKey = (id?: string) => ["settings", "closure", id] as const;

export function useClosure(enabled: boolean) {
  const id = useOrganizationId();
  return useQuery({
    queryKey: closureKey(id),
    queryFn: async () => (await api.get<Closure>(`organizations/${id}/closure/`)).data,
    enabled: Boolean(id) && enabled,
  });
}

export function useClosureActions() {
  const id = useOrganizationId();
  const client = useQueryClient();
  const onSuccess = (data: Closure) => {
    client.setQueryData(closureKey(id), data);
  };
  const request = useMutation({
    mutationFn: async (payload: { name: string; password: string; reason: string }) =>
      (await api.post<Closure>(`organizations/${id}/closure/`, payload)).data,
    onSuccess,
  });
  const giveUp = useMutation({
    mutationFn: async () => (await api.delete<Closure & { renewal_resumed: boolean }>(`organizations/${id}/closure/`)).data,
    onSuccess,
  });
  return { request, giveUp };
}
