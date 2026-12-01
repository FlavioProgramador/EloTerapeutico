import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

import type { RuleScope } from "../payout-rules";

export type PayoutKind = "percent" | "fixed";

export interface PayoutClosing {
  id: number;
  therapist: number;
  therapist_name: string;
  month: string;
  status: "draft" | "confirmed";
  sessions: number;
  total: string;
  expense_status: "" | "pending" | "partial" | "paid" | "overdue" | "cancelled" | "refunded" | "deleted";
  due_date: string | null;
  confirmed_at: string | null;
}

export interface PayoutItem {
  id: number;
  session_at: string;
  patient_name: string;
  type_label: string;
  base_value: string;
  rule_label: string;
  kind: PayoutKind;
  rate: string;
  amount: string;
}

export interface PayoutDetail extends PayoutClosing {
  items: PayoutItem[];
  outdated: number;
  can_reopen: boolean;
}

export interface PayoutOpen {
  therapist: number;
  therapist_name: string;
  sessions: number;
  base: string;
  amount: string;
}

export interface PayoutMonth {
  month: string;
  can_manage: boolean;
  own_only: boolean;
  has_rules: boolean;
  open: PayoutOpen[];
  without_rule: number;
  without_value: number;
  closings: PayoutClosing[];
}

export interface PayoutRule extends RuleScope {
  id: number;
  therapist_name: string;
  patient_name: string;
  insurance_name: string;
  service_type_name: string;
  kind: PayoutKind;
  value: string;
}

export type PayoutRuleInput = RuleScope & { kind: PayoutKind; value: string };

export interface PayoutSettings {
  auto_draft: boolean;
  draft_day: number;
}

export interface PayoutRules {
  can_manage: boolean;
  rules: PayoutRule[];
  professionals: Array<{ id: number; name: string }>;
  settings: PayoutSettings;
}

const root = (organizationId?: string) => ["payouts", organizationId] as const;

function useRoot() {
  return root(useOrganization().activeOrganization?.id);
}

export function usePayoutMonth(month: string) {
  const base = useRoot();
  return useQuery({
    queryKey: [...base, "month", month],
    queryFn: async () => (await api.get<PayoutMonth>("finances/payouts/", { params: { month } })).data,
    enabled: Boolean(base[1]),
  });
}

export function usePayoutDetail(id: number) {
  const base = useRoot();
  return useQuery({
    queryKey: [...base, "closing", id],
    queryFn: async () => (await api.get<PayoutDetail>(`finances/payouts/${id}/`)).data,
    staleTime: 0,
  });
}

export function usePayoutActions() {
  const client = useQueryClient();
  const base = useRoot();
  const refresh = () => client.invalidateQueries({ queryKey: base });
  // Confirmar e reabrir mexem em Contas a pagar.
  const refreshAll = () => {
    void client.invalidateQueries({ queryKey: ["financeiro"] });
    void client.invalidateQueries({ queryKey: ["transactions"] });
    return refresh();
  };
  const generate = useMutation({
    mutationFn: async (payload: { month: string; therapist?: number }) =>
      (await api.post<PayoutClosing[]>("finances/payouts/generate/", payload)).data,
    onSuccess: refresh,
  });
  const confirm = useMutation({
    mutationFn: async ({ id, due_date }: { id: number; due_date: string }) =>
      (await api.post<PayoutDetail>(`finances/payouts/${id}/confirm/`, { due_date })).data,
    onSuccess: refreshAll,
  });
  const reopen = useMutation({
    mutationFn: async (id: number) => (await api.post<PayoutDetail>(`finances/payouts/${id}/reopen/`)).data,
    onSuccess: refreshAll,
  });
  const discard = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`finances/payouts/${id}/`);
    },
    onSuccess: refresh,
  });
  return { generate, confirm, reopen, discard };
}

export function usePayoutRules() {
  const base = useRoot();
  return useQuery({
    queryKey: [...base, "rules"],
    queryFn: async () => (await api.get<PayoutRules>("finances/payout-rules/")).data,
    enabled: Boolean(base[1]),
  });
}

export function usePayoutRuleActions() {
  const client = useQueryClient();
  const base = useRoot();
  const refresh = () => client.invalidateQueries({ queryKey: base });
  const save = useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: PayoutRuleInput }) =>
      id
        ? (await api.patch<PayoutRule>(`finances/payout-rules/${id}/`, data)).data
        : (await api.post<PayoutRule>("finances/payout-rules/", data)).data,
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`finances/payout-rules/${id}/`);
    },
    onSuccess: refresh,
  });
  const settings = useMutation({
    mutationFn: async (data: Partial<PayoutSettings>) =>
      (await api.patch<PayoutSettings>("finances/payout-rules/settings/", data)).data,
    onSuccess: refresh,
  });
  return { save, remove, settings };
}
