/**
 * Schemas de validação Zod para transações financeiras.
 */

import { z } from "zod";

import { moneyError } from "../../../lib/money.ts";

export const transactionSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Descrição é obrigatória.")
    .max(255, "Descrição limitada a 255 caracteres."),
  // "1.234,56" na tela; a conversão para a API é feita por toApiMoney.
  amount: z.string().superRefine((value, context) => {
    const message = moneyError(value, { label: "o valor" });
    if (message) context.addIssue({ code: "custom", message });
  }),
  type: z.enum(["income", "expense"], "Tipo é obrigatório."),
  category: z.enum(
    ["session", "subscription", "material", "rent", "utilities", "taxes", "software", "marketing", "services", "refund", "other"],
    "Categoria é obrigatória.",
  ),
  expense_category: z.string().optional(),
  supplier: z.string().optional(),
  status: z.enum(["pending", "paid", "overdue", "cancelled"]),
  due_date: z
    .string()
    .min(1, "Data de vencimento é obrigatória.")
    .refine((val) => !isNaN(Date.parse(val)), "Data inválida."),
  payment_date: z.string().optional().or(z.literal("")),
  payment_method: z
    .enum([
      "pix",
      "credit_card",
      "debit_card",
      "cash",
      "bank_transfer",
      "boleto",
      "payment_link",
      "uninformed",
      "other",
    ])
    .optional(),
  patient: z.union([z.string(), z.number()]).optional(),
  appointment: z.union([z.string(), z.number()]).optional(),
  payment_link: z
    .string()
    .url("Link de pagamento inválido")
    .optional()
    .or(z.literal("")),
  notes: z.string().max(500).optional().or(z.literal("")),
});

export type TransactionFormData = z.infer<typeof transactionSchema>;
