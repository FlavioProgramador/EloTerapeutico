"use client";

import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { FinancialPaymentMethod, FinancialTransaction } from "@/types";
import { todayISO } from "@/lib/utils";

interface Props {
  transaction: FinancialTransaction | null;
  onClose: () => void;
  onConfirm: (data: {
    id: number;
    paymentMethod?: FinancialPaymentMethod;
    paidAt?: string;
  }) => void;
  isPending?: boolean;
}

export function FinanceiroMarkPaidModal({
  transaction,
  onClose,
  onConfirm,
  isPending,
}: Props) {
  const [paidAt, setPaidAt] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<
    FinancialPaymentMethod | ""
  >("");

  const baseId = useId();
  const paidAtInputId = `${baseId}-paid-at`;
  const paymentMethodSelectId = `${baseId}-payment-method`;

  useEffect(() => {
    if (transaction) {
      setPaidAt(todayISO()); // Default: today
      setPaymentMethod(transaction.payment_method || "uninformed");
    }
  }, [transaction]);

  if (!transaction) return null;

  const handleClose = () => {
    if (!isPending) {
      onClose();
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;

    onConfirm({
      id: transaction.id,
      paymentMethod: (paymentMethod ||
        "uninformed") as FinancialPaymentMethod,
      paidAt,
    });
  };

  return (
    <Modal isOpen={!!transaction} onClose={handleClose} title="Confirmar Pagamento">
      <form onSubmit={handleSubmit} className="space-y-4 pt-2">
        <Input
          id={paidAtInputId}
          label="Data do pagamento"
          type="date"
          value={paidAt}
          onChange={(e) => setPaidAt(e.target.value)}
          disabled={isPending}
        />

        <div className="space-y-1.5">
          <label htmlFor={paymentMethodSelectId} className="text-sm font-semibold text-foreground">
            Meio de pagamento
          </label>
          <select
            id={paymentMethodSelectId}
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(e.target.value as FinancialPaymentMethod)
            }
            disabled={isPending}
            className="flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <option value="uninformed">Selecionar (opcional)</option>
            <option value="pix">PIX</option>
            <option value="boleto">Boleto</option>
            <option value="credit_card">Cartão de Crédito</option>
            <option value="debit_card">Cartão de Débito</option>
            <option value="bank_transfer">Transferência Bancária</option>
            <option value="cash">Dinheiro</option>
            <option value="payment_link">Link de Pag. (WhatsApp)</option>
            <option value="other">Outro</option>
          </select>
        </div>

        <div className="mt-6 flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>
            Cancelar
          </Button>
          <Button
            type="submit"
            className="bg-blue-500 hover:bg-blue-600 text-white"
            disabled={isPending}
            isLoading={isPending}
          >
            Confirmar
          </Button>
        </div>
      </form>
    </Modal>
  );
}
