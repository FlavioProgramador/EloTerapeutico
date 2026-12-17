"use client";

import Link from "next/link";
import { Loader2, RotateCcw, TriangleAlert } from "lucide-react";

import { formatCurrency } from "../checkout/checkout-formatters";
import type { BillingShellController } from "../hooks/use-billing-shell";
import type { Subscription } from "../types";
import { formatBillingDate, statusLabel } from "./billing-rules";
import { Alert, Badge, BillingHeader, EmptyState, Info, Success } from "./billing-ui";
import { BillingIntervalToggle, PlanGrid } from "./plan-grid";

function modalityLabel(order: NonNullable<Subscription["billing_order"]>) {
  const interval = order.billing_interval === "MONTHLY" ? "Mensal" : "Anual";
  const model =
    order.billing_model === "INSTALLMENT" ? "Parcelado" : order.billing_model === "ONE_TIME" ? "À vista" : "Recorrente";
  return `${interval} · ${model}`;
}

/** `embedded`: dentro de Configurações, onde o título da seção já aparece. */
export function SubscriptionView({ billing, embedded }: { billing: BillingShellController; embedded: boolean }) {
  const { subscription } = billing;

  return (
    <section className="space-y-8">
      {!embedded && (
        <BillingHeader
          title="Minha assinatura"
          description="Gerencie o período de acesso, renovação, plano e cobranças."
        />
      )}
      {billing.error && <Alert>{billing.error}</Alert>}
      {billing.success && <Success>{billing.success}</Success>}

      <div className="mx-auto max-w-5xl">
        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm md:p-8">
          {subscription ? (
            <SubscriptionDetails subscription={subscription} billing={billing} />
          ) : (
            <EmptyState
              title="Nenhuma assinatura operacional"
              description="Escolha um plano para liberar os módulos do Elo Terapêutico."
              actionHref="/planos"
              actionLabel="Ver planos"
            />
          )}
        </div>
      </div>

      {billing.showPlans && subscription && (
        <div className="mt-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="mb-6 text-center">
            <h3 className="text-2xl font-bold text-foreground">Planos disponíveis</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              O plano atual será preservado até a confirmação do novo checkout.
            </p>
          </div>
          <BillingIntervalToggle interval={billing.interval} onChange={billing.setInterval} />
          <PlanGrid
            plans={billing.plans}
            subscription={subscription}
            interval={billing.interval}
            onSelect={billing.handleSubscribe}
            actionLoading={billing.actionLoading}
          />
        </div>
      )}
    </section>
  );
}

function SubscriptionDetails({ subscription, billing }: { subscription: Subscription; billing: BillingShellController }) {
  const order = subscription.billing_order;
  const isAnnualPaid = order?.billing_interval === "YEARLY" && order.status === "PAID";
  const { actionLoading } = billing;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-3xl font-extrabold tracking-tight text-foreground">{subscription.plan.name}</h2>
            <Badge status={subscription.status}>{statusLabel[subscription.status] || subscription.status}</Badge>
          </div>
          <p className="mt-2 text-sm font-medium text-muted-foreground">{subscription.plan.description}</p>
          {order?.plan_price && (
            <p className="mt-2 text-sm font-semibold text-primary">
              {order.plan_price.name} · {formatCurrency(order.total_amount, order.currency)}
            </p>
          )}
        </div>
        <div
          className={`rounded-2xl px-4 py-3 text-sm font-bold ${subscription.has_access ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}
        >
          {subscription.has_access ? "Acesso liberado" : "Acesso restrito"}
        </div>
      </div>

      {subscription.cancel_at_period_end && (
        <div className="flex gap-3 rounded-2xl border border-warning/20 bg-warning-soft p-4 text-sm text-warning">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <strong>Cancelamento agendado</strong>
            <p className="mt-1">
              O acesso permanecerá disponível até {formatBillingDate(subscription.access_ends_at)}.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Info
          label={isAnnualPaid ? "Acesso válido até" : "Fim do período"}
          value={formatBillingDate(subscription.access_ends_at || subscription.current_period_end)}
        />
        <Info label="Modalidade" value={order ? modalityLabel(order) : "Legada"} />
        <Info label="Parcelas" value={order ? `${order.paid_installments} de ${order.installment_count} pagas` : "—"} />
        <Info label="Gateway" value={subscription.gateway_name} />
      </div>

      {subscription.status === "PAST_DUE" && (
        <div className="rounded-2xl border border-danger/20 bg-danger-soft p-4 text-sm text-danger">
          Há uma cobrança vencida. O período de tolerância termina em{" "}
          {formatBillingDate(subscription.grace_period_ends_at)}.
        </div>
      )}

      <div className="flex flex-wrap gap-3 border-t border-border pt-5">
        <Link
          href="/dashboard/assinatura/faturas"
          className="rounded-xl bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary shadow-sm transition hover:bg-primary/20"
        >
          Ver faturas
        </Link>
        <button
          onClick={billing.toggleShowPlans}
          className="rounded-xl border border-border bg-background px-5 py-2.5 text-sm font-bold text-foreground transition hover:bg-muted"
        >
          {billing.showPlans ? "Ocultar planos" : "Alterar plano"}
        </button>
        {subscription.cancel_at_period_end ? (
          <button
            onClick={billing.handleResume}
            disabled={actionLoading === "resume"}
            className="ml-auto inline-flex items-center gap-2 rounded-xl border border-primary/20 px-5 py-2.5 text-sm font-bold text-primary hover:bg-primary/10 disabled:opacity-60"
          >
            {actionLoading === "resume" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}{" "}
            Retomar renovação
          </button>
        ) : (
          <button
            onClick={billing.handleScheduleCancellation}
            disabled={actionLoading === "schedule"}
            className="ml-auto rounded-xl border border-danger/20 px-5 py-2.5 text-sm font-bold text-danger hover:bg-danger-soft disabled:opacity-60"
          >
            {actionLoading === "schedule" ? "Agendando..." : "Cancelar no fim do período"}
          </button>
        )}
      </div>

      <details className="rounded-2xl border border-border bg-muted/20 p-4">
        <summary className="cursor-pointer text-sm font-bold text-muted-foreground">Opções avançadas</summary>
        <p className="mt-3 text-sm text-muted-foreground">
          O cancelamento imediato pode retirar o acesso antes do fim do período. Estornos seguem uma política separada.
        </p>
        <button
          onClick={billing.handleImmediateCancel}
          disabled={actionLoading === "cancel"}
          className="mt-3 rounded-xl border border-danger/20 px-4 py-2 text-sm font-bold text-danger hover:bg-danger-soft disabled:opacity-60"
        >
          {actionLoading === "cancel" ? "Cancelando..." : "Cancelar imediatamente"}
        </button>
      </details>
    </div>
  );
}
