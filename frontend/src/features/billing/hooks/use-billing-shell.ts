"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/auth";

import {
  cancelSubscription,
  getMySubscription,
  getPaymentSummary,
  getSubscriptionState,
  listPayments,
  listPlans,
  refreshPayment,
  resumeSubscription,
  scheduleCancellation,
  startTrial,
} from "../api";
import {
  type BillingAction,
  type BillingMode,
  extractBillingError,
  type PaymentFilter,
  paymentMatchesFilter,
  registerPath,
} from "../shell/billing-rules";
import type { BillingInterval, Payment, PaymentSummary, Plan, Subscription } from "../types";

/**
 * Dados e ações das telas de assinatura. Cada modo carrega só o que usa; as
 * ações de cancelar, retomar e testar o plano ficam aqui, fora das telas.
 */
export function useBillingShell(mode: BillingMode) {
  const confirm = useConfirm();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<BillingAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showPlans, setShowPlans] = useState(false);
  const [interval, setInterval] = useState<BillingInterval>("MONTHLY");
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("ALL");
  const [trialAvailable, setTrialAvailable] = useState(false);
  const { isAuthenticated, isLoading: authLoading, logout } = useAuth();

  const shouldLoadPlans = useMemo(() => ["plans", "subscription", "upgrade"].includes(mode), [mode]);

  // Na página de planos a pessoa pode estar logada sem plano: descobre se o
  // teste gratuito ainda está disponível para oferecer o botão certo.
  useEffect(() => {
    if (mode !== "plans" || authLoading || !isAuthenticated) return;
    let mounted = true;
    getSubscriptionState()
      .then((state) => {
        if (!mounted) return;
        setSubscription(state.subscription);
        setTrialAvailable(
          state.trialAvailable && !["ACTIVE", "TRIALING"].includes(state.subscription?.status ?? ""),
        );
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [mode, authLoading, isAuthenticated]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [plansData, subscriptionData, paymentsData, summaryData] = await Promise.all([
          shouldLoadPlans ? listPlans() : Promise.resolve([]),
          mode !== "plans" ? getMySubscription().catch(() => null) : Promise.resolve(null),
          mode === "payments" ? listPayments() : Promise.resolve([]),
          mode === "payments" ? getPaymentSummary() : Promise.resolve(null),
        ]);
        if (!mounted) return;
        setPlans(plansData);
        setSubscription(subscriptionData);
        setPayments(paymentsData);
        setSummary(summaryData);
      } catch (err) {
        if (mounted) setError(extractBillingError(err));
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [mode, shouldLoadPlans]);

  const filteredPayments = useMemo(
    () => payments.filter((payment) => paymentMatchesFilter(payment, paymentFilter)),
    [paymentFilter, payments],
  );

  function handleSubscribe(planId: number) {
    const plan = plans.find((item) => item.id === planId);
    if (!plan) {
      setError("Plano não encontrado para checkout.");
      return;
    }
    const checkoutPath = `/checkout?plan=${encodeURIComponent(plan.slug)}&interval=${interval}`;
    if (!authLoading && !isAuthenticated) {
      // O cadastro lê plano, ciclo e modalidade da URL: no modo PAID ele cria
      // a assinatura pendente e devolve a pessoa direto para o checkout.
      window.location.href = registerPath(plan, interval, "PAID");
      return;
    }
    setActionLoading(planId);
    window.location.href = checkoutPath;
  }

  async function handleStartTrial(planId: number) {
    const plan = plans.find((item) => item.id === planId);
    if (!plan) return;
    if (!isAuthenticated) {
      window.location.href = registerPath(plan, interval, "TRIAL");
      return;
    }
    setActionLoading(`trial-${planId}`);
    setError(null);
    try {
      const result = await startTrial({ plan: plan.slug, billing_interval: interval });
      toast.success("Teste gratuito iniciado", {
        description: `Você tem 7 dias para usar o plano ${plan.name}.`,
      });
      window.location.assign(result.next || "/onboarding");
    } catch (err) {
      setError(extractBillingError(err));
      setActionLoading(null);
    }
  }

  /** Roda uma ação da assinatura com o estado de carregamento e as mensagens de sempre. */
  async function runSubscriptionAction(
    action: "schedule" | "resume" | "cancel",
    request: () => Promise<Subscription>,
    successMessage: string,
  ) {
    setActionLoading(action);
    setError(null);
    setSuccess(null);
    try {
      setSubscription(await request());
      setSuccess(successMessage);
    } catch (err) {
      setError(extractBillingError(err));
    } finally {
      setActionLoading(null);
    }
  }

  async function handleScheduleCancellation() {
    const confirmed = await confirm({
      title: "Cancelar a renovação?",
      description: "O acesso continua até o fim do período já pago.",
      confirmLabel: "Cancelar renovação",
      cancelLabel: "Manter assinatura",
      tone: "danger",
    });
    if (!confirmed) return;
    await runSubscriptionAction(
      "schedule",
      scheduleCancellation,
      "Cancelamento agendado. Seu acesso continuará até o fim do período atual.",
    );
  }

  function handleResume() {
    return runSubscriptionAction("resume", resumeSubscription, "Renovação retomada com sucesso.");
  }

  async function handleImmediateCancel() {
    const confirmed = await confirm({
      title: "Cancelar a assinatura agora?",
      description: "O acesso ao sistema pode ser retirado imediatamente.",
      confirmLabel: "Cancelar agora",
      cancelLabel: "Manter assinatura",
      tone: "danger",
    });
    if (!confirmed) return;
    await runSubscriptionAction("cancel", cancelSubscription, "Assinatura cancelada.");
  }

  async function handleRefreshPayment(paymentId: number) {
    setActionLoading(`payment-${paymentId}`);
    setError(null);
    try {
      const updated = await refreshPayment(paymentId);
      setPayments((current) => current.map((payment) => (payment.id === updated.id ? updated : payment)));
      setSummary(await getPaymentSummary());
    } catch (err) {
      setError(extractBillingError(err));
    } finally {
      setActionLoading(null);
    }
  }

  return {
    loading,
    error,
    success,
    plans,
    subscription,
    summary,
    filteredPayments,
    paymentFilter,
    setPaymentFilter,
    interval,
    setInterval,
    showPlans,
    toggleShowPlans: () => setShowPlans((current) => !current),
    actionLoading,
    isAuthenticated,
    trialAvailable: !isAuthenticated || trialAvailable,
    logout,
    handleSubscribe,
    handleStartTrial,
    handleScheduleCancellation,
    handleResume,
    handleImmediateCancel,
    handleRefreshPayment,
  };
}

export type BillingShellController = ReturnType<typeof useBillingShell>;
