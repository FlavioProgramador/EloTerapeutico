"use client";

import Link from "next/link";
import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react";

import type { BillingShellController } from "../hooks/use-billing-shell";
import type { Subscription } from "../types";
import { statusLabel } from "./billing-rules";
import { Alert, Badge } from "./billing-ui";
import { BillingIntervalToggle, PlanGrid } from "./plan-grid";

type StatusMode = "pending" | "success" | "upgrade";

function statusCopy(mode: StatusMode, subscription: Subscription | null) {
  const active = subscription?.status === "ACTIVE";
  return {
    pending: {
      title: "Pagamento em processamento",
      description:
        "A contratação foi criada. O backend aguarda a confirmação do Asaas para liberar o acesso.",
    },
    success: {
      title: active ? "Assinatura ativa" : "Aguardando confirmação",
      description: active ? "Seu plano já está liberado." : "Acompanhe o pagamento na área de faturas.",
    },
    upgrade: {
      title: "Recurso disponível em outro plano",
      description:
        "Escolha um plano superior. Sua assinatura atual será preservada até a confirmação da nova contratação.",
    },
  }[mode];
}

/** Retorno do checkout (pendente, sucesso) e aviso de recurso de outro plano. */
export function StatusView({ mode, subscription }: { mode: StatusMode; subscription: Subscription | null }) {
  const copy = statusCopy(mode, subscription);
  const status = subscription?.status || "PENDING";

  return (
    <section className="mx-auto flex min-h-[520px] max-w-3xl items-center justify-center px-4 py-12">
      <div className="rounded-3xl border border-border bg-card p-8 text-center shadow-sm">
        <ShieldCheck className="mx-auto h-10 w-10 text-primary" />
        <Badge status={status}>{mode === "upgrade" ? "Upgrade" : statusLabel[status]}</Badge>
        <h1 className="mt-5 text-3xl font-bold text-foreground">{copy.title}</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{copy.description}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/dashboard/assinatura"
            className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-sm hover:opacity-90"
          >
            Ver assinatura
          </Link>
          <Link
            href="/dashboard/assinatura/faturas"
            className="rounded-xl border border-border px-5 py-2.5 text-sm font-bold text-foreground hover:bg-muted"
          >
            Ver faturas
          </Link>
        </div>
      </div>
    </section>
  );
}

const navLinkClass =
  "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground";

/** Página pública de planos: comparação, teste gratuito e checkout. */
export function PlansView({ billing }: { billing: BillingShellController }) {
  const { isAuthenticated } = billing;

  return (
    <section className="space-y-8 px-4 py-6 md:px-8 lg:px-12">
      <nav aria-label="Navegação dos planos" className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <Link href={isAuthenticated ? "/dashboard" : "/"} className={navLinkClass}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {isAuthenticated ? "Voltar ao painel" : "Voltar ao início"}
        </Link>
        {isAuthenticated ? (
          <button type="button" onClick={() => void billing.logout()} className={navLinkClass}>
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sair
          </button>
        ) : (
          <Link
            href="/login?next=/planos"
            className="rounded-xl px-3 py-2 text-sm font-semibold text-primary transition hover:bg-primary/10"
          >
            Já tenho conta
          </Link>
        )}
      </nav>
      <div className="mx-auto max-w-4xl text-center">
        <Badge>Planos Elo Terapêutico</Badge>
        <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-foreground md:text-5xl">
          Escolha a modalidade ideal para seu consultório
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-muted-foreground">
          Compare mensal, anual à vista e anual parcelado. Dados clínicos nunca são enviados ao gateway.
        </p>
      </div>
      {billing.error && (
        <div className="mx-auto max-w-4xl">
          <Alert>{billing.error}</Alert>
        </div>
      )}
      <BillingIntervalToggle interval={billing.interval} onChange={billing.setInterval} />
      <PlanGrid
        plans={billing.plans}
        subscription={billing.subscription}
        interval={billing.interval}
        onSelect={billing.handleSubscribe}
        actionLoading={billing.actionLoading}
        trialAvailable={billing.trialAvailable}
        onStartTrial={billing.handleStartTrial}
      />
    </section>
  );
}
