"use client";

import { Loader2 } from "lucide-react";

import { useBillingShell } from "./hooks/use-billing-shell";
import type { BillingMode } from "./shell/billing-rules";
import { PaymentsView } from "./shell/payments-view";
import { PlansView, StatusView } from "./shell/status-and-plans-views";
import { SubscriptionView } from "./shell/subscription-view";

/**
 * Telas de assinatura (planos, minha assinatura, faturas e retornos do
 * checkout). Só escolhe a visão; dados e ações ficam em useBillingShell.
 *
 * `embedded`: dentro de Configurações, onde o título da seção já aparece.
 */
export function BillingShell({ mode, embedded = false }: { mode: BillingMode; embedded?: boolean }) {
  const billing = useBillingShell(mode);

  if (billing.loading) {
    return (
      <section className="flex min-h-[420px] items-center justify-center rounded-3xl border border-border bg-card">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando informações de assinatura...
        </div>
      </section>
    );
  }

  if (mode === "payments") return <PaymentsView billing={billing} />;
  if (mode === "subscription") return <SubscriptionView billing={billing} embedded={embedded} />;
  if (mode === "pending" || mode === "success" || mode === "upgrade") {
    return <StatusView mode={mode} subscription={billing.subscription} />;
  }
  return <PlansView billing={billing} />;
}
