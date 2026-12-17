"use client";

import { Check, Loader2, Sparkles } from "lucide-react";

import { formatCurrency } from "../checkout/checkout-formatters";
import type { BillingInterval, Plan, PlanPrice, Subscription } from "../types";
import { type BillingAction, featureLabels, preferredPrice } from "./billing-rules";
import { EmptyState } from "./billing-ui";

export function BillingIntervalToggle({
  interval,
  onChange,
}: {
  interval: BillingInterval;
  onChange: (value: BillingInterval) => void;
}) {
  return (
    <div className="mx-auto mb-7 grid max-w-sm grid-cols-2 gap-1 rounded-2xl bg-muted/50 p-1.5">
      {(["MONTHLY", "YEARLY"] as BillingInterval[]).map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onChange(item)}
          className={`rounded-xl px-4 py-3 text-sm font-bold transition ${interval === item ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
        >
          {item === "MONTHLY" ? "Mensal" : "Anual"}
        </button>
      ))}
    </div>
  );
}

type PlanGridProps = {
  plans: Plan[];
  subscription: Subscription | null;
  interval: BillingInterval;
  onSelect: (planId: number) => void;
  actionLoading: BillingAction;
  trialAvailable?: boolean;
  onStartTrial?: (planId: number) => void;
};

export function PlanGrid({ plans, interval, ...rest }: PlanGridProps) {
  const available = plans
    .map((plan) => ({ plan, price: preferredPrice(plan, interval) }))
    .filter((entry): entry is { plan: Plan; price: PlanPrice } => Boolean(entry.price));

  if (available.length === 0) {
    return (
      <EmptyState
        title="Nenhum plano disponível"
        description="Cadastre preços ativos no admin para esta modalidade."
      />
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {available.map(({ plan, price }, index) => (
        <PlanCard key={`${plan.id}-${price.id}`} plan={plan} price={price} index={index} interval={interval} {...rest} />
      ))}
    </div>
  );
}

function PlanCard({
  plan,
  price,
  index,
  interval,
  subscription,
  onSelect,
  actionLoading,
  trialAvailable = false,
  onStartTrial,
}: Omit<PlanGridProps, "plans"> & { plan: Plan; price: PlanPrice; index: number }) {
  const recommended = plan.slug === "profissional";
  const current = subscription?.plan.id === plan.id && subscription.billing_order?.plan_price.id === price.id;
  const offersTrial = trialAvailable && Boolean(onStartTrial);

  return (
    <article
      className={`group relative flex flex-col rounded-3xl border bg-card p-7 shadow-sm transition-all hover:-translate-y-1 hover:shadow-lg ${recommended ? "border-primary/50" : "border-border"}`}
      style={{ animationDelay: `${index * 100}ms` }}
    >
      {recommended && (
        <div className="absolute inset-x-0 -top-4 mx-auto w-fit rounded-full bg-primary px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-primary-foreground shadow-sm">
          Recomendado
        </div>
      )}
      {current && (
        <div className="absolute right-5 top-5 rounded-full bg-muted/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          Plano atual
        </div>
      )}
      <h2 className="mt-2 text-xl font-bold text-foreground">{plan.name}</h2>
      <p className="mt-3 min-h-[3rem] text-sm leading-relaxed text-muted-foreground">{plan.description}</p>
      <div className="mt-6">
        <span className="text-4xl font-extrabold tracking-tight text-foreground">
          {formatCurrency(price.total_amount, price.currency)}
        </span>
        <span className="ml-1 text-sm font-medium text-muted-foreground">/{interval === "MONTHLY" ? "mês" : "ano"}</span>
        {price.billing_model === "INSTALLMENT" && (
          <p className="mt-2 text-sm font-bold text-primary">
            Até {price.max_installments}x de {formatCurrency(price.installment_amount_from_max, price.currency)}
          </p>
        )}
        {Number(price.discount_percentage) > 0 && (
          <p className="mt-1 text-sm font-bold text-success">Economize {price.discount_percentage}%</p>
        )}
      </div>
      <div className="my-7 h-px w-full bg-border" />
      <ul className="mb-8 flex-1 space-y-3.5 text-sm text-muted-foreground">
        {Object.entries(plan.features)
          .filter(([, enabled]) => enabled)
          .map(([key]) => (
            <FeatureItem key={key}>{featureLabels[key as keyof Plan["features"]]}</FeatureItem>
          ))}
        <FeatureItem>{plan.max_patients ? `Até ${plan.max_patients} pacientes` : "Pacientes ilimitados"}</FeatureItem>
      </ul>
      {offersTrial && !current && (
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() => onStartTrial?.(plan.id)}
          className="mb-2.5 mt-auto inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3.5 text-sm font-bold text-primary-foreground shadow-sm transition hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {actionLoading === `trial-${plan.id}` ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          )}
          Testar 7 dias grátis
        </button>
      )}
      <button
        type="button"
        disabled={current || actionLoading === plan.id}
        onClick={() => onSelect(plan.id)}
        className={`w-full rounded-2xl px-4 py-3.5 text-sm font-bold shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed ${offersTrial && !current ? "" : "mt-auto"} ${current ? "bg-muted/50 text-muted-foreground" : offersTrial ? "border border-border bg-card text-foreground hover:bg-muted" : recommended ? "bg-primary text-primary-foreground hover:opacity-90" : "bg-primary/10 text-primary hover:bg-primary/20"}`}
      >
        {current ? "Sua modalidade atual" : actionLoading === plan.id ? "Abrindo checkout..." : `Assinar ${plan.name}`}
      </button>
    </article>
  );
}

function FeatureItem({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 rounded-full bg-primary/10 p-1">
        <Check className="h-3 w-3 text-primary" strokeWidth={3} />
      </span>
      <span className="font-medium text-foreground/80">{children}</span>
    </li>
  );
}
