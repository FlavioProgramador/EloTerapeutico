"use client";

import { useState } from "react";

import type { FinancialTransaction } from "@/types";

import { FinanceiroBillingModal } from "./components/financeiro-billing-modal";
import { FinanceiroNewBillingModal } from "./components/financeiro-new-billing-modal";
import { FinanceiroHeader } from "./components/financeiro-header";
import { FinanceiroMarkPaidModal } from "./components/financeiro-mark-paid-modal";
import { FinanceiroSubscriptionModal } from "./components/financeiro-subscription-modal";
import { FinanceiroSubscriptionsPanel } from "./components/financeiro-subscriptions-panel";
import { FinanceiroOverview } from "./components/financeiro-overview";
import { FinanceiroTabs } from "./components/financeiro-tabs";
import { FinanceiroTransactionModal } from "./components/financeiro-transaction-modal";
import { FinanceiroTransactionsPanel } from "./components/financeiro-transactions-panel";
import { useFinanceiroPage } from "./hooks/use-financeiro-page";
import { OnlinePaymentsCard } from "./components/online-payments-card";
import { InvoicesPanel } from "./components/invoices-panel";
import { PayoutsPanel } from "./components/payouts-panel";
import { PaymentLinkModal } from "./components/payment-link-modal";
import { CarneLeaoModal } from "./components/carne-leao-modal";
import { useDownloadReceipt } from "./hooks/use-receipts";

export function FinanceiroDashboard() {
  const page = useFinanceiroPage();
  const [linkFor, setLinkFor] = useState<FinancialTransaction | null>(null);
  const [carneLeaoOpen, setCarneLeaoOpen] = useState(false);
  const receipt = useDownloadReceipt();
  const newLaunch = () =>
    page.setModal(
      page.tab === "subscriptions" ? "subscription" : "transaction",
    );

  return (
    <div className="space-y-5">
      <FinanceiroHeader
        hidden={page.hidden}
        preset={page.preset}
        startDate={page.startDate}
        endDate={page.endDate}
        onToggleHidden={page.toggleHidden}
        onPreset={page.changePreset}
        onStartDate={page.setStartDate}
        onEndDate={page.setEndDate}
        onNewLaunch={newLaunch}
      />
      <FinanceiroOverview
        summary={page.summary.data}
        isLoading={page.summary.isLoading}
        hidden={page.hidden}
        startDate={page.startDate}
        endDate={page.endDate}
        onShowOverdue={(kind) => {
          page.setTab(kind);
          page.setStatusFilter("overdue");
          // Leva até a lista, que fica abaixo dos gráficos.
          window.requestAnimationFrame(() =>
            document
              .getElementById("financeiro-lancamentos")
              ?.scrollIntoView({ behavior: "smooth", block: "start" }),
          );
        }}
      />

      <div
        id="financeiro-lancamentos"
        className="flex scroll-mt-4 flex-wrap items-center justify-between gap-3 pt-1"
      >
        <FinanceiroTabs
          value={page.tab}
          onChange={page.setTab}
          counts={
            page.tab === "payouts" || page.tab === "invoices"
              ? undefined
              : page.tab === "subscriptions"
              ? { subscriptions: page.subscriptions.data?.length }
              : { [page.tab]: page.transactions.isLoading ? undefined : page.visibleTransactions.length }
          }
        />
        {page.tab === "payouts" || page.tab === "invoices" ? null : page.tab === "subscriptions" ? (
          <FilterPills
            label="Situação das mensalidades"
            value={page.subscriptionStatus}
            onChange={page.setSubscriptionStatus}
            options={[
              ["active", "Ativas"],
              ["paused", "Pausadas"],
              ["ended", "Encerradas"],
              ["cancelled", "Canceladas"],
            ]}
          />
        ) : (
          <FilterPills
            label="Status dos lançamentos"
            value={page.statusFilter}
            onChange={page.setStatusFilter}
            options={[
              ["all", "Todos"],
              ["pending", "Pendentes"],
              ["overdue", "Vencidos"],
              ["paid", "Pagos"],
              ["cancelled", "Cancelados"],
            ]}
          />
        )}
      </div>

      {page.tab === "payouts" ? (
        <PayoutsPanel hidden={page.hidden} />
      ) : page.tab === "invoices" ? (
        <InvoicesPanel hidden={page.hidden} />
      ) : page.tab === "subscriptions" ? (
        <FinanceiroSubscriptionsPanel
          subscriptions={page.subscriptions.data ?? []}
          isLoading={page.subscriptions.isLoading}
          hidden={page.hidden}
          onCreate={() => page.setModal("subscription")}
          onStatusChange={(id, status) =>
            page.updateSubscription.mutate({ id, status })
          }
          actionPending={page.updateSubscription.isPending}
        />
      ) : (
        <div className="grid gap-3">
        {page.tab === "income" && <OnlinePaymentsCard />}
        <FinanceiroTransactionsPanel
          mode={page.tab}
          transactions={page.visibleTransactions}
          isLoading={page.transactions.isLoading}
          hidden={page.hidden}
          onCreate={() => page.setModal("transaction")}
          onGenerateCharges={
            page.tab === "income" ? () => page.setModal("billing") : undefined
          }
          onNewCharge={
            page.tab === "income"
              ? () => page.setModal("new-billing")
              : undefined
          }
          onMarkPaid={(id) => {
            const tx = page.visibleTransactions.find((t) => t.id === id);
            if (tx) page.setMarkPaidTransaction(tx);
          }}
          onCancel={(id) => page.cancel.mutate(id)}
          onDelete={(id) => page.remove.mutate(id)}
          onRefund={(id) => page.refund.mutate(id)}
          onPaymentLink={(id) => {
            const tx = page.visibleTransactions.find((t) => t.id === id);
            if (tx) setLinkFor(tx);
          }}
          onReceipt={(id) => receipt.mutate(id)}
          onCarneLeao={page.tab === "income" ? () => setCarneLeaoOpen(true) : undefined}
          onEdit={(id) => {
            const tx = page.visibleTransactions.find((t) => t.id === id);
            if (!tx) return;
            if (tx.status === "refunded") {
              import("sonner").then(({ toast }) =>
                toast.info("Transações estornadas não podem ser editadas."),
              );
              return;
            }
            page.setEditingTransaction(tx);
            page.setModal("transaction");
          }}
          actionPending={
            page.markPaid.isPending ||
            page.cancel.isPending ||
            page.remove.isPending ||
            page.refund.isPending
          }
        />
        </div>
      )}
      <PaymentLinkModal transaction={linkFor} onClose={() => setLinkFor(null)} />
      <CarneLeaoModal open={carneLeaoOpen} onClose={() => setCarneLeaoOpen(false)} />

      <FinanceiroTransactionModal
        open={page.modal === "transaction"}
        mode={page.tab === "expense" || page.tab === "payouts" ? "expense" : "income"}
        patients={page.patients}
        transaction={page.editingTransaction}
        onClose={() => {
          page.setModal(null);
          page.setEditingTransaction(null);
        }}
      />
      <FinanceiroSubscriptionModal
        open={page.modal === "subscription"}
        patients={page.patients}
        onClose={() => page.setModal(null)}
      />
      <FinanceiroBillingModal
        open={page.modal === "billing"}
        appointments={page.unbilled.data ?? []}
        onClose={() => page.setModal(null)}
      />
      <FinanceiroNewBillingModal
        open={page.modal === "new-billing"}
        patients={page.patients}
        unbilled={page.unbilled.data ?? []}
        onClose={() => page.setModal(null)}
      />
      <FinanceiroMarkPaidModal
        transaction={page.markPaidTransaction}
        onClose={() => page.setMarkPaidTransaction(null)}
        onConfirm={(data) => {
          page.markPaid.mutate(data, {
            onSuccess: () => page.setMarkPaidTransaction(null),
          });
        }}
        isPending={page.markPaid.isPending}
      />
    </div>
  );
}

function FilterPills({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<[string, string]>;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-full border border-border bg-secondary/50 p-[3px]">
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className={
            value === option
              ? "rounded-full bg-card px-3 py-1.5 text-[12.5px] text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
              : "rounded-full px-3 py-1.5 text-[12.5px] text-muted-foreground transition hover:text-foreground"
          }
        >
          {text}
        </button>
      ))}
    </div>
  );
}
