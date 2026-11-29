"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { toApiMoney } from "@/lib/money";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { Patient } from "@/types";
import { useCreateMonthlySubscription } from "../hooks/use-financeiro-dashboard";
import {
  subscriptionSchema,
  type SubscriptionFormData,
} from "../schemas/subscription.schemas";
import { PatientCombobox } from "@/features/patients/components/patient-combobox";
import { fieldControlClass } from "@/lib/form-styles";

interface Props {
  open: boolean;
  patients: Patient[];
  onClose: () => void;
}
const weekdays = [
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
  "Domingo",
];

export function FinanceiroSubscriptionModal({
  open,
  patients,
  onClose,
}: Props) {
  const mutation = useCreateMonthlySubscription();
  const form = useForm<SubscriptionFormData>({
    resolver: zodResolver(subscriptionSchema),
    defaultValues: {
      frequency: "weekly",
      weekday: 0,
      appointment_time: "09:00",
      duration_minutes: 50,
      monthly_amount: "",
      due_day: 5,
      preferred_payment_method: "uninformed",
      reminder_days_before: 5,
      notes: "",
    },
  });

  useEffect(() => {
    if (open)
      form.reset({
        patient: undefined,
        frequency: "weekly",
        weekday: 0,
        appointment_time: "09:00",
        first_appointment_date: "",
        duration_minutes: 50,
        monthly_amount: "",
        due_day: 5,
        first_due_date: "",
        reminder_days_before: 5,
        preferred_payment_method: "uninformed",
        payment_link: "",
        notes: "",
      });
  }, [open, form]);

  const submit = form.handleSubmit((data) =>
    mutation.mutate(
      {
        ...data,
        monthly_amount: toApiMoney(data.monthly_amount),
        first_due_date: data.first_due_date || undefined,
        payment_link: data.payment_link || undefined,
      },
      { onSuccess: onClose },
    ),
  );

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Nova mensalidade"
      description="Configure uma assinatura mensal para o paciente."
      className="max-w-xl"
    >
      <form className="space-y-5" onSubmit={submit}>
        <PatientCombobox
          label="Paciente"
          required
          allowClear={false}
          patients={patients}
          value={form.watch("patient")}
          onChange={(id) =>
            form.setValue("patient", id ?? Number.NaN, { shouldDirty: true, shouldValidate: true })
          }
          error={form.formState.errors.patient ? "Selecione um paciente." : undefined}
        />

        <div className="border-t border-border pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Configuração do agendamento
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-semibold">
              Frequência
              <select
                className={fieldControlClass}
                {...form.register("frequency")}
              >
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quinzenal</option>
                <option value="monthly">Mensal</option>
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-semibold">
              Dia da semana
              <select
                className={fieldControlClass}
                {...form.register("weekday", { valueAsNumber: true })}
              >
                {weekdays.map((day, index) => (
                  <option key={day} value={index}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
            <Input
              label="Horário"
              type="time"
              {...form.register("appointment_time")}
            />
            <Input
              label="Duração (minutos)"
              type="number"
              min={15}
              {...form.register("duration_minutes", { valueAsNumber: true })}
            />
            <Input
              label="Primeiro agendamento"
              type="date"
              error={form.formState.errors.first_appointment_date?.message}
              {...form.register("first_appointment_date")}
            />
          </div>
        </div>

        <div className="border-t border-border pt-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Configuração financeira
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <CurrencyInput
              label="Valor da mensalidade"
              error={form.formState.errors.monthly_amount?.message}
              {...form.register("monthly_amount")}
            />
            <Input
              label="Dia do vencimento"
              type="number"
              min={1}
              max={28}
              {...form.register("due_day", { valueAsNumber: true })}
            />
            <Input
              label="Vencimento da 1ª cobrança"
              type="date"
              {...form.register("first_due_date")}
            />
            <Input
              label="Cobrar quantos dias antes"
              hint="A cobrança do mês é criada e o link de pagamento vai por e-mail com essa antecedência."
              type="number"
              min={0}
              max={28}
              {...form.register("reminder_days_before", {
                valueAsNumber: true,
              })}
            />
          </div>
          <div className="mt-4">
            <Input
              label="Link fixo de pagamento (opcional)"
              hint="Só se você não usa o pagamento online do Mercado Pago, que já gera um link por cobrança."
              placeholder="https://..."
              error={form.formState.errors.payment_link?.message}
              {...form.register("payment_link")}
            />
          </div>
        </div>

        <Textarea
          label="Observações"
          placeholder="Informações adicionais"
          {...form.register("notes")}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={mutation.isPending}>
            Criar mensalidade
          </Button>
        </div>
      </form>
    </Modal>
  );
}
