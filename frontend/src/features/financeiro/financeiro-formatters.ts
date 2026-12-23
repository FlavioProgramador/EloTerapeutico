import { todayISO } from "../../lib/utils.ts";

export function formatCurrency(value?: string | number, hidden = false) {
  if (hidden) return "R$ ••••••";
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number.isFinite(parsed) ? parsed : 0);
}

export function formatDate(value?: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(
    new Date(`${value.slice(0, 10)}T12:00:00Z`),
  );
}

export function currentMonthRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { startDate: todayISO(start), endDate: todayISO(end) };
}

export const TRANSACTION_STATUS_LABELS: Record<string, string> = {
  pending: "Pendente",
  partial: "Parcialmente pago",
  paid: "Pago",
  overdue: "Vencido",
  cancelled: "Cancelado",
  refunded: "Estornado",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  uninformed: "—",
  pix: "PIX",
  credit_card: "Cartão de Crédito",
  debit_card: "Cartão de Débito",
  cash: "Dinheiro",
  bank_transfer: "Transferência",
  boleto: "Boleto",
  payment_link: "Link Pgto.",
  other: "Outro",
};
