import { CheckCircle2, FileSpreadsheet, Plus, ReceiptText, XCircle } from "lucide-react";

import { Badge, getTransactionStatusVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonTable } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { FinancialTransaction } from "@/types";

import {
  formatCurrency,
  formatDate,
  TRANSACTION_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
} from "../financeiro-formatters";
import { FinanceiroActionsMenu } from "./financeiro-actions-menu";

interface Props {
  mode: "income" | "expense";
  transactions: FinancialTransaction[];
  isLoading: boolean;
  hidden: boolean;
  onCreate: () => void;
  onMarkPaid: (id: number) => void;
  onCancel: (id: number) => void;
  onEdit?: (id: number) => void;
  onDelete?: (id: number) => void;
  onRefund?: (id: number) => void;
  onPaymentLink?: (id: number) => void;
  onReceipt?: (id: number) => void;
  onCarneLeao?: () => void;
  onGenerateCharges?: () => void;
  onNewCharge?: () => void;
  actionPending?: boolean;
}

export function FinanceiroTransactionsPanel({
  mode,
  transactions,
  isLoading,
  hidden,
  onCreate,
  onMarkPaid,
  onCancel,
  onEdit,
  onDelete,
  onRefund,
  onPaymentLink,
  onReceipt,
  onCarneLeao,
  onGenerateCharges,
  onNewCharge,
  actionPending,
}: Props) {
  const isIncome = mode === "income";
  const title = isIncome ? "Contas a receber" : "Contas a pagar";
  const description = isIncome
    ? "Cobranças pendentes de pacientes"
    : "Despesas e contas pendentes";

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          <p className="text-[13px] text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isIncome && onGenerateCharges && (
            <Button
              variant="outline"
              size="sm"
              onClick={onGenerateCharges}
              leftIcon={<ReceiptText className="h-4 w-4" />}
            >
              Gerar cobranças do mês
            </Button>
          )}
          {isIncome && onCarneLeao && (
            <Button
              variant="outline"
              size="sm"
              onClick={onCarneLeao}
              leftIcon={<FileSpreadsheet className="h-4 w-4" />}
            >
              Carnê-Leão
            </Button>
          )}
          {isIncome && onNewCharge && (
            <Button
              variant="outline"
              size="sm"
              onClick={onNewCharge}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Nova cobrança
            </Button>
          )}
          <Button
            size="sm"
            onClick={onCreate}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {isIncome ? "Nova receita" : "Nova despesa"}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="p-5">
          <SkeletonTable />
        </div>
      ) : transactions.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="h-5 w-5 text-muted-foreground" />}
          title={
            isIncome
              ? "Nenhuma conta a receber cadastrada"
              : "Nenhuma conta a pagar cadastrada"
          }
          description="Os lançamentos compatíveis com os filtros selecionados aparecerão aqui."
          action={
            <Button size="sm" onClick={onCreate}>
              Criar lançamento
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="border-b border-border bg-secondary/40 text-[11.5px] uppercase tracking-[0.04em] text-muted-foreground">
              <tr>
                {isIncome && <th className="px-5 py-3">Paciente</th>}
                <th className="px-5 py-3">Descrição</th>
                <th className="px-5 py-3">Valor</th>
                <th className="px-5 py-3">Vencimento</th>
                <th className="px-5 py-3">Data pgto.</th>
                <th className="px-5 py-3">Forma</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((transaction) => (
                <tr
                  key={transaction.id}
                  className="border-b border-border/60 last:border-0 hover:bg-secondary/20"
                >
                  {isIncome && (
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-[9px] text-[11px] font-semibold",
                            AVATAR_TONES[(transaction.patient ?? transaction.id) % AVATAR_TONES.length],
                          )}
                        >
                          {initials(transaction.patient_name)}
                        </span>
                        <span className="font-medium">{transaction.patient_name ?? "—"}</span>
                      </div>
                    </td>
                  )}
                  <td className="max-w-72 truncate px-5 py-4">
                    {transaction.description || "Sem descrição"}
                    {!isIncome ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {[transaction.category_display, transaction.supplier_name].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-5 py-4 font-medium tabular-nums">
                    {formatCurrency(transaction.amount, hidden)}
                  </td>
                  <td className="px-5 py-4">
                    {formatDate(transaction.due_date)}
                  </td>
                  <td className="px-5 py-4">
                    {formatDate(transaction.payment_date)}
                  </td>
                  <td className="px-5 py-4">
                    {transaction.payment_method && transaction.payment_method !== "uninformed" ? (
                      <span className="rounded-md border border-border px-1.5 py-0.5 text-[10.5px] font-medium uppercase tracking-[0.04em]">
                        {PAYMENT_METHOD_LABELS[transaction.payment_method]}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <Badge
                      variant={getTransactionStatusVariant(
                        transaction.is_overdue ? "overdue" : transaction.status,
                      )}
                    >
                      {statusText(transaction)}
                    </Badge>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex justify-end gap-1">
                      <FinanceiroActionsMenu
                        transaction={transaction}
                        onEdit={onEdit}
                        onMarkPaid={onMarkPaid}
                        onCancel={onCancel}
                        onDelete={onDelete}
                        onRefund={onRefund}
                        onPaymentLink={onPaymentLink}
                        onReceipt={onReceipt}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
        {transactions.length} registro{transactions.length === 1 ? "" : "s"}
      </div>
    </Card>
  );
}

const AVATAR_TONES = [
  "bg-success-soft text-success",
  "bg-info-soft text-info",
  "bg-warning-soft text-warning",
  "bg-primary-soft text-primary",
  "bg-danger-soft text-danger",
];

function initials(name?: string) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function statusText(transaction: FinancialTransaction) {
  if (transaction.is_overdue && transaction.status === "pending" && transaction.due_date) {
    const days = Math.floor(
      (Date.now() - new Date(`${transaction.due_date.slice(0, 10)}T12:00:00Z`).getTime()) / 86_400_000,
    );
    return days > 0 ? `Vencido · ${days} dia${days === 1 ? "" : "s"}` : "Vencido";
  }
  return TRANSACTION_STATUS_LABELS[transaction.status] ?? transaction.status;
}
