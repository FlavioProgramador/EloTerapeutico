"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { usePatients } from "@/features/patients/hooks/use-patients";
import { todayISO } from "@/lib/utils";
import { currentMonthRange } from "../financeiro-formatters";
import type { FinanceiroTab } from "../components/financeiro-header";
import {
  useFinanceiroDashboard,
  useMonthlySubscriptions,
  useUpdateMonthlySubscriptionStatus,
} from "./use-financeiro-dashboard";
import {
  useCancelTransaction,
  useMarkAsPaid,
  useTransactions,
  useUnbilledAppointments,
  useDeleteTransaction,
  useRefundTransaction,
} from "./use-financeiro";

export type FinanceiroModal =
  | "transaction"
  | "subscription"
  | "billing"
  | "new-billing"
  | null;
import type { FinancialTransaction } from "@/types";

function range(preset: string) {
  const now = new Date();
  if (preset === "previous") {
    return {
      startDate: new Date(now.getFullYear(), now.getMonth() - 1, 1)
        .toISOString()
        .slice(0, 10),
      endDate: new Date(now.getFullYear(), now.getMonth(), 0)
        .toISOString()
        .slice(0, 10),
    };
  }
  if (preset === "next30") {
    const end = new Date(now);
    end.setDate(end.getDate() + 30);
    return {
      startDate: now.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
    };
  }
  return currentMonthRange();
}

/**
 * Avisa quando uma receita que estava em aberto aparece paga numa recarga
 * (pagamento online confirmado) e atualiza os totais do topo.
 */
function usePaidNotice(items: FinancialTransaction[] | undefined) {
  const queryClient = useQueryClient();
  const openIds = useRef<Set<number> | null>(null);

  useEffect(() => {
    if (!items) return;
    const previous = openIds.current;
    const nowOpen = new Set<number>();
    const newlyPaid: FinancialTransaction[] = [];
    for (const item of items) {
      if (item.type !== "income") continue;
      if (item.status === "pending" || item.status === "overdue") nowOpen.add(item.id);
      else if (item.status === "paid" && previous?.has(item.id)) newlyPaid.push(item);
    }
    openIds.current = nowOpen;
    if (!newlyPaid.length) return;
    queryClient.invalidateQueries({ queryKey: ["financeiro", "dashboard"] });
    // Baixa feita agora pela própria equipe já tem o aviso dela.
    const recentAction = queryClient
      .getMutationCache()
      .getAll()
      .some((mutation) => Date.now() - mutation.state.submittedAt < 15_000);
    if (recentAction) return;
    const first = newlyPaid[0];
    toast.success(
      newlyPaid.length === 1
        ? `Pagamento recebido${first.patient_name ? `: ${first.patient_name}` : ""}.`
        : `${newlyPaid.length} pagamentos recebidos.`,
    );
  }, [items, queryClient]);
}

export function useFinanceiroPage() {
  const initial = currentMonthRange();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<FinanceiroTab>(() =>
    ({ repasses: "payouts", notas: "invoices" } as const)[searchParams.get("aba") ?? ""] ?? "income",
  );
  const [modal, setModal] = useState<FinanceiroModal>(null);
  const [markPaidTransaction, setMarkPaidTransaction] =
    useState<FinancialTransaction | null>(null);
  const [editingTransaction, setEditingTransaction] =
    useState<FinancialTransaction | null>(null);
  const [hidden, setHidden] = useState(false);
  const [preset, setPreset] = useState("current");
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [statusFilter, setStatusFilter] = useState("all");
  const [subscriptionStatus, setSubscriptionStatus] = useState("active");

  useEffect(
    () => setHidden(localStorage.getItem("financeiro-hide-values") === "true"),
    [],
  );
  const toggleHidden = () =>
    setHidden((value) => {
      localStorage.setItem("financeiro-hide-values", String(!value));
      return !value;
    });
  const changePreset = (value: string) => {
    setPreset(value);
    if (value !== "custom") {
      const next = range(value);
      setStartDate(next.startDate);
      setEndDate(next.endDate);
    }
  };

  const summary = useFinanceiroDashboard(startDate, endDate);
  const patients = usePatients({ status: "active" });
  // "Vencidos" busca no servidor tudo o que venceu e segue em aberto, de
  // qualquer mês: o período do topo não esconde cobrança atrasada antiga.
  const overdueMode = statusFilter === "overdue";
  const yesterday = (() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return todayISO(date);
  })();
  const transactions = useTransactions({
    transaction_type: tab === "subscriptions" || tab === "payouts" || tab === "invoices" ? undefined : tab,
    payment_status:
      statusFilter === "all" ? undefined : overdueMode ? "pending" : statusFilter,
    due_date_lte: overdueMode ? yesterday : undefined,
    ordering: overdueMode ? "due_date" : undefined,
    page_size: 100,
  }, { watchOpenIncome: tab === "income" });
  usePaidNotice(transactions.data);
  const subscriptions = useMonthlySubscriptions(subscriptionStatus);
  const unbilled = useUnbilledAppointments();
  const markPaid = useMarkAsPaid();
  const cancel = useCancelTransaction();
  const updateSubscription = useUpdateMonthlySubscriptionStatus();
  const remove = useDeleteTransaction();
  const refund = useRefundTransaction();

  const visibleTransactions = useMemo(
    () =>
      (transactions.data ?? []).filter((item) => {
        if (tab === "subscriptions" || item.type !== tab) return false;
        if (overdueMode) return Boolean(item.due_date && item.due_date <= yesterday);
        const itemDate =
          item.due_date || item.payment_date || item.created_at.slice(0, 10);
        return itemDate >= startDate && itemDate <= endDate;
      }),
    [transactions.data, tab, startDate, endDate, overdueMode, yesterday],
  );

  return {
    tab,
    setTab,
    modal,
    setModal,
    markPaidTransaction,
    setMarkPaidTransaction,
    editingTransaction,
    setEditingTransaction,
    hidden,
    toggleHidden,
    preset,
    changePreset,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    statusFilter,
    setStatusFilter,
    subscriptionStatus,
    setSubscriptionStatus,
    summary,
    transactions,
    visibleTransactions,
    subscriptions,
    unbilled,
    markPaid,
    cancel,
    updateSubscription,
    remove,
    refund,
    patients: patients.data?.results ?? [],
  };
}
