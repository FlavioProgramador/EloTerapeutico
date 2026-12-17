"use client";

import { Calendar as CalendarIcon, Check, Download, ExternalLink, FileText, Loader2, RefreshCw } from "lucide-react";

import { formatCurrency } from "../checkout/checkout-formatters";
import type { BillingShellController } from "../hooks/use-billing-shell";
import type { Payment } from "../types";
import { formatBillingDate, PAYMENT_FILTERS, paymentMethodLabel, statusLabel } from "./billing-rules";
import { Alert, Badge, BillingHeader, EmptyState, Metric } from "./billing-ui";

export function PaymentsView({ billing }: { billing: BillingShellController }) {
  const { summary } = billing;

  return (
    <section className="space-y-8">
      <BillingHeader
        title="Minhas faturas"
        description="Acompanhe parcelas, vencimentos, comprovantes e links de pagamento."
      />
      {billing.error && <Alert>{billing.error}</Alert>}

      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Total contratado" value={formatCurrency(summary.total_amount)} />
          <Metric label="Total pago" value={formatCurrency(summary.paid_amount)} />
          <Metric label="Parcelas pagas" value={`${summary.paid_installments} de ${summary.total_installments}`} />
          <Metric
            label="Próximo vencimento"
            value={formatBillingDate(summary.next_due_date)}
            danger={summary.overdue_installments > 0}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2" aria-label="Filtrar faturas">
        {PAYMENT_FILTERS.map(([filter, label]) => (
          <button
            key={filter}
            type="button"
            onClick={() => billing.setPaymentFilter(filter)}
            className={`rounded-xl px-4 py-2 text-sm font-bold transition ${billing.paymentFilter === filter ? "bg-primary text-primary-foreground" : "border border-border bg-card hover:bg-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mx-auto max-w-5xl">
        {billing.filteredPayments.length === 0 ? (
          <EmptyState title="Nenhuma fatura encontrada" description="Não existem faturas com o filtro selecionado." />
        ) : (
          <div className="space-y-4">
            {billing.filteredPayments.map((payment) => (
              <PaymentCard
                key={payment.id}
                payment={payment}
                refreshing={billing.actionLoading === `payment-${payment.id}`}
                onRefresh={() => billing.handleRefreshPayment(payment.id)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

const linkClass = "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold";

function PaymentCard({
  payment,
  refreshing,
  onRefresh,
}: {
  payment: Payment;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <article className="group rounded-3xl border border-border bg-card p-5 shadow-sm transition hover:border-primary/30 hover:shadow-md">
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-muted/50 text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
            <FileText className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <strong className="text-lg text-foreground">{payment.installment_label}</strong>
              <Badge status={payment.status}>{statusLabel[payment.status] || payment.status}</Badge>
            </div>
            <p className="mt-1 text-xl font-extrabold">{formatCurrency(payment.amount, payment.currency)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <CalendarIcon className="h-3.5 w-3.5" /> Vencimento: {formatBillingDate(payment.due_date)}
              </span>
              {payment.paid_at && (
                <span className="flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-success" /> Pago em: {formatBillingDate(payment.paid_at)}
                </span>
              )}
              {payment.invoice_number && <span>Fatura: {payment.invoice_number}</span>}
              <span>{paymentMethodLabel(payment.billing_type)}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm font-bold hover:bg-muted disabled:opacity-60"
            aria-label={`Atualizar ${payment.installment_label}`}
          >
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Atualizar
          </button>
          {payment.invoice_url && (
            <a
              href={payment.invoice_url}
              target="_blank"
              rel="noreferrer"
              className={`${linkClass} bg-primary/10 text-primary hover:bg-primary/20`}
            >
              <ExternalLink className="h-4 w-4" /> Fatura
            </a>
          )}
          {!payment.invoice_url && payment.bank_slip_url && (
            <a
              href={payment.bank_slip_url}
              target="_blank"
              rel="noreferrer"
              className={`${linkClass} bg-primary/10 text-primary hover:bg-primary/20`}
            >
              <Download className="h-4 w-4" /> Boleto
            </a>
          )}
          {payment.transaction_receipt_url && (
            <a
              href={payment.transaction_receipt_url}
              target="_blank"
              rel="noreferrer"
              className={`${linkClass} border border-border hover:bg-muted`}
            >
              <Download className="h-4 w-4" /> Comprovante
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
