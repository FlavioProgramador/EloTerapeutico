"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId } from "react";
import { useForm, useWatch } from "react-hook-form";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input, Textarea } from "@/components/ui/input";
import { formatBRL, parseMoney, toApiMoney, toInputMoney } from "@/lib/money";
import {
  ChipGroup,
  ChoiceCards,
  FormSection,
  SwitchRow,
  fieldSelectClass,
  relativeDueLabel,
} from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import type { FinancialTransaction, Patient } from "@/types";

import {
  useCreateTransaction,
  useUpdateTransaction,
} from "../hooks/use-financeiro";
import {
  transactionSchema,
  type TransactionFormData,
} from "../schemas/transaction.schemas";
import { useCatalog } from "@/features/settings/catalogs";
import { PatientCombobox } from "@/features/patients/components/patient-combobox";
import { todayISO } from "@/lib/utils";

interface Props {
  open: boolean;
  mode: "income" | "expense";
  patients: Patient[];
  onClose: () => void;
  /** Quando informado, o modal edita esta transação em vez de criar uma nova. */
  transaction?: FinancialTransaction | null;
}

export function FinanceiroTransactionModal({
  open,
  mode,
  patients,
  onClose,
  transaction = null,
}: Props) {
  const isEditing = transaction !== null;
  const createMutation = useCreateTransaction();
  const updateMutation = useUpdateTransaction(transaction?.id ?? 0);
  const mutation = isEditing ? updateMutation : createMutation;
  const today = todayISO();
  const form = useForm<TransactionFormData>({
    resolver: zodResolver(transactionSchema),
    defaultValues: {
      type: mode,
      category: mode === "income" ? "session" : "other",
      amount: "",
      status: "pending",
      due_date: today,
      payment_method: "uninformed",
      payment_date: "",
      payment_link: "",
      description: "",
      notes: "",
    },
  });
  const status = useWatch({ control: form.control, name: "status" });
  const formType = useWatch({ control: form.control, name: "type" });
  const category = useWatch({ control: form.control, name: "category" });
  const amountText = useWatch({ control: form.control, name: "amount" });
  const dueDate = useWatch({ control: form.control, name: "due_date" });
  const description = useWatch({ control: form.control, name: "description" });
  const paymentMethodId = useId();
  const categoryId = useId();
  const supplierId = useId();
  const keep = (item: { id: number; is_active: boolean }, current?: number | null) => item.is_active || item.id === current;
  const categories = (useCatalog("categories", open).data ?? []).filter((item) => keep(item, transaction?.expense_category));
  const suppliers = (useCatalog("suppliers", open).data ?? []).filter((item) => keep(item, transaction?.supplier));
  const amountValue = parseMoney(amountText ?? "");
  const canSubmit = Boolean(amountValue && amountValue > 0 && description?.trim() && dueDate);
  const categoryOptions = (
    formType === "income"
      ? [
          { value: "session", label: "Sessão" },
          { value: "subscription", label: "Mensalidade" },
          { value: "material", label: "Material" },
          { value: "other", label: "Outros" },
        ]
      : []
  ) as Array<{ value: TransactionFormData["category"]; label: string }>;

  useEffect(() => {
    if (open && transaction && transaction.status !== "refunded") {
      form.reset({
        type: transaction.type,
        category: transaction.category,
        expense_category: transaction.expense_category ? String(transaction.expense_category) : "",
        supplier: transaction.supplier ? String(transaction.supplier) : "",
        amount: toInputMoney(transaction.amount),
        status: transaction.status,
        due_date: transaction.due_date,
        payment_method: transaction.payment_method ?? "uninformed",
        payment_date: transaction.payment_date?.slice(0, 10) ?? "",
        payment_link: transaction.payment_link ?? "",
        description: transaction.description,
        patient: transaction.patient,
        appointment: transaction.appointment,
        notes: transaction.notes ?? "",
      });
    } else if (open) {
      form.reset({
        type: mode,
        category: mode === "income" ? "session" : "other",
        expense_category: "",
        supplier: "",
        amount: "",
        status: "pending",
        due_date: today,
        payment_method: "uninformed",
        payment_date: "",
        payment_link: "",
        description: "",
        patient: undefined,
        appointment: undefined,
        notes: "",
      });
    }
  }, [open, mode, today, form, transaction]);

  const submit = form.handleSubmit((data) => {
    const run = isEditing ? updateMutation.mutate : createMutation.mutate;
    run(
      {
        ...data,
        expense_category: data.type === "expense" && data.expense_category ? Number(data.expense_category) : null,
        supplier: data.type === "expense" && data.supplier ? Number(data.supplier) : null,
        amount: Number(toApiMoney(data.amount)),
        patient: data.patient ? Number(data.patient) : undefined,
        appointment: data.appointment ? Number(data.appointment) : undefined,
        payment_date:
          data.status === "paid" ? data.payment_date || today : undefined,
      },
      { onSuccess: onClose },
    );
  });

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={isEditing ? "Editar transação" : "Nova transação"}
      description={
        isEditing
          ? "Ajuste os dados do lançamento."
          : "Campos com * são obrigatórios. Você pode editar depois."
      }
    >
      <form noValidate onSubmit={submit}>
        <FormSection step={1} title="O que é">
          <ChoiceCards
            label="Tipo de lançamento"
            value={formType}
            onChange={(next) => {
              form.setValue("type", next, { shouldDirty: true });
              if (next === "expense") {
                form.setValue("category", "other");
              }
              if (next === "expense") form.setValue("patient", "");
            }}
            options={[
              {
                value: "income",
                title: "Receita",
                description: "Dinheiro que entra",
                icon: <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />,
                tone: "bg-success-soft text-success",
              },
              {
                value: "expense",
                title: "Despesa",
                description: "Dinheiro que sai",
                icon: <ArrowUpRight className="h-4 w-4" aria-hidden="true" />,
                tone: "bg-danger-soft text-danger",
              },
            ]}
          />
          {formType === "expense" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-1.5">
                <label htmlFor={categoryId} className="text-sm font-medium text-foreground">Categoria</label>
                <select id={categoryId} className={fieldSelectClass} {...form.register("expense_category")}>
                  <option value="">Sem categoria</option>
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid content-start gap-1.5">
                <label htmlFor={supplierId} className="text-sm font-medium text-foreground">Fornecedor</label>
                <select
                  id={supplierId}
                  className={fieldSelectClass}
                  {...form.register("supplier", {
                    onChange: (event) => {
                      // A categoria habitual do fornecedor entra se nenhuma foi escolhida.
                      const picked = suppliers.find((item) => String(item.id) === event.target.value);
                      if (picked?.category && !form.getValues("expense_category")) {
                        form.setValue("expense_category", String(picked.category));
                      }
                    },
                  })}
                >
                  <option value="">Sem fornecedor</option>
                  {suppliers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
          <div className="grid content-start gap-1.5">
            <span className="text-sm font-medium text-foreground">Categoria</span>
            <ChipGroup
              label="Categoria"
              value={category}
              onChange={(next) => form.setValue("category", next, { shouldDirty: true })}
              options={categoryOptions}
            />
          </div>
          )}
        </FormSection>

        <FormSection step={2} title="Valor e vencimento">
          <div className="grid gap-4 sm:grid-cols-2">
            <CurrencyInput
              label="Valor"
              required
              error={form.formState.errors.amount?.message}
              {...form.register("amount")}
            />
            <Input
              label="Vencimento"
              type="date"
              required
              hint={relativeDueLabel(dueDate ?? "") || undefined}
              error={form.formState.errors.due_date?.message}
              {...form.register("due_date")}
            />
          </div>
        </FormSection>

        {formType === "income" && (
          <FormSection step={3} title="Paciente">
            <PatientCombobox
              label="Paciente"
              patients={patients}
              value={form.watch("patient")}
              onChange={(id) =>
                form.setValue("patient", id === undefined ? "" : String(id), { shouldDirty: true })
              }
            />
          </FormSection>
        )}

        <FormSection step={formType === "income" ? 4 : 3} title="Pagamento">
          <SwitchRow
            title="Já foi pago"
            description={
              status === "paid"
                ? "Lançamento registrado como quitado."
                : "Deixe desligado para cobrar ou pagar depois."
            }
            checked={status === "paid"}
            onChange={(checked) => {
              form.setValue("status", checked ? "paid" : "pending", { shouldDirty: true });
              if (checked && !form.getValues("payment_date")) form.setValue("payment_date", today);
            }}
          />
          {status === "paid" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid content-start gap-1.5">
                <label htmlFor={paymentMethodId} className="text-sm font-medium text-foreground">
                  Forma de pagamento
                </label>
                <select id={paymentMethodId} className={fieldSelectClass} {...form.register("payment_method")}>
                  <option value="uninformed">Não informado</option>
                  <option value="pix">PIX</option>
                  <option value="boleto">Boleto</option>
                  <option value="credit_card">Cartão de crédito</option>
                  <option value="debit_card">Cartão de débito</option>
                  <option value="cash">Dinheiro</option>
                  <option value="bank_transfer">Transferência bancária</option>
                  <option value="other">Outro</option>
                </select>
              </div>
              <Input
                label="Data do pagamento"
                type="date"
                optional
                hint="Vazio usa a data de hoje."
                error={form.formState.errors.payment_date?.message}
                {...form.register("payment_date")}
              />
            </div>
          )}
          {formType === "income" && status !== "paid" && (
            <Input
              label="Link de pagamento"
              optional
              type="url"
              placeholder="https://..."
              hint="Se informado, vai na cobrança por WhatsApp no lugar dos dados bancários."
              error={form.formState.errors.payment_link?.message}
              {...form.register("payment_link")}
            />
          )}
        </FormSection>

        <FormSection step={formType === "income" ? 5 : 4} title="Descrição">
          <Textarea
            label="Descrição"
            required
            maxLength={255}
            showCount
            currentLength={description?.length ?? 0}
            rows={2}
            className="min-h-[72px]"
            placeholder={formType === "income" ? "Ex.: Sessão individual de março" : "Ex.: Aluguel da sala"}
            error={form.formState.errors.description?.message}
            {...form.register("description")}
          />
        </FormSection>

        <div className="sticky -bottom-6 -mx-6 -mb-6 mt-2 flex flex-wrap items-center gap-3 border-t border-border bg-card px-6 py-3.5">
          <div className="mr-auto">
            <span className="block text-xs text-muted-foreground">
              {formType === "income" ? "Total a receber" : "Total a pagar"}
            </span>
            <strong className="text-lg tabular-nums">{formatBRL(amountValue ?? 0)}</strong>
          </div>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            isLoading={mutation.isPending}
            disabled={!canSubmit || mutation.isPending}
            title={canSubmit ? undefined : "Preencha valor, vencimento e descrição"}
          >
            {isEditing ? "Salvar" : formType === "income" ? "Registrar receita" : "Registrar despesa"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
