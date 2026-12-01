"use client";

import * as React from "react";
import { BellRing, CalendarOff, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SwitchRow } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { useOrganization } from "@/contexts/organization";
import { canManageSection } from "@/features/organizations/capabilities";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";

import { useClinic, useHolidayMutations, useHolidays, type Holiday, type HolidayInput } from "../clinic";
import { Field, ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";

const monthFormat = new Intl.DateTimeFormat("pt-BR", { month: "short" });
const weekdayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });

/** Próxima ocorrência: feriado anual que já passou vai para o ano seguinte. */
function nextDate(holiday: Holiday, today: Date) {
  const [year, month, day] = holiday.date.split("-").map(Number);
  if (!holiday.repeats_yearly) return new Date(year, month - 1, day);
  const candidate = new Date(today.getFullYear(), month - 1, day);
  return candidate < today ? new Date(today.getFullYear() + 1, month - 1, day) : candidate;
}

export function HolidaysSection() {
  const { activeMembership } = useOrganization();
  const clinic = useClinic();
  const holidays = useHolidays();
  const { remove, national } = useHolidayMutations();
  const confirm = useConfirm();
  const [editing, setEditing] = React.useState<Holiday | "new" | null>(null);

  if (clinic.isLoading || holidays.isLoading) return <SectionSkeleton />;
  if (clinic.isError || holidays.isError || !clinic.data || !holidays.data) {
    return (
      <SectionError
        message="Não foi possível carregar os feriados."
        onRetry={() => {
          void clinic.refetch();
          void holidays.refetch();
        }}
      />
    );
  }
  const canManage = canManageSection(activeMembership, "holidays");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const rows = holidays.data
    .map((holiday) => ({ holiday, date: nextDate(holiday, today) }))
    .sort((a, b) => Number(a.date < today) - Number(b.date < today) || a.date.getTime() - b.date.getTime());

  async function addNational() {
    try {
      const { created } = await national.mutateAsync();
      toast.success(created ? `${created} feriados nacionais adicionados.` : "Os feriados nacionais já estão na lista.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível adicionar os feriados."));
    }
  }

  async function removeHoliday(holiday: Holiday) {
    const ok = await confirm({
      title: `Remover ${holiday.name}?`,
      description: "As sessões já marcadas nesse dia não mudam.",
      confirmLabel: "Remover",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(holiday.id);
      toast.success("Feriado removido.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível remover."));
    }
  }

  return (
    <div className="space-y-4">
      {!canManage ? <ReadOnlyNotice>Seu papel permite ver os feriados, mas não alterar.</ReadOnlyNotice> : null}
      <SettingsCard
        title="Feriados da clínica"
        description="Nos dias fechados, a agenda online e os horários sugeridos ficam vazios."
        action={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" isLoading={national.isPending} onClick={() => void addNational()}>
                Adicionar nacionais
              </Button>
              <Button type="button" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
                Novo feriado
              </Button>
            </div>
          ) : undefined
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            icon={<CalendarOff />}
            title="Nenhum feriado cadastrado"
            description="Comece pelos nacionais com um clique e depois inclua os da sua cidade."
          />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map(({ holiday, date }) => (
              <li key={holiday.id} className={date < today ? "flex items-center gap-3 py-3 opacity-60" : "flex items-center gap-3 py-3"}>
                <span className="grid w-12 shrink-0 place-items-center rounded-xl bg-secondary py-1.5 leading-tight">
                  <b className="text-base font-semibold tabular-nums">{date.getDate()}</b>
                  <span className="text-[11px] uppercase text-muted-foreground">{monthFormat.format(date).replace(".", "")}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{holiday.name}</span>
                  <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span>
                      {weekdayFormat.format(date)}, {date.getFullYear()}
                    </span>
                    {holiday.repeats_yearly ? (
                      <span className="inline-flex items-center gap-1">
                        <Repeat className="size-3" aria-hidden="true" /> todo ano
                      </span>
                    ) : null}
                    {holiday.alert_on_booking ? (
                      <span className="inline-flex items-center gap-1">
                        <BellRing className="size-3" aria-hidden="true" /> alerta ao agendar
                      </span>
                    ) : null}
                    {!holiday.is_closed ? <span>aberto</span> : null}
                  </span>
                </span>
                {canManage ? (
                  <>
                    <button
                      type="button"
                      aria-label={`Editar ${holiday.name}`}
                      onClick={() => setEditing(holiday)}
                      className="grid size-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover ${holiday.name}`}
                      onClick={() => void removeHoliday(holiday)}
                      className="grid size-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
      {editing ? <HolidayModal holiday={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function HolidayModal({ holiday, onClose }: { holiday?: Holiday; onClose: () => void }) {
  const { save } = useHolidayMutations();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [form, setForm] = React.useState<HolidayInput>({
    name: holiday?.name ?? "",
    date: holiday?.date ?? "",
    repeats_yearly: holiday?.repeats_yearly ?? false,
    alert_on_booking: holiday?.alert_on_booking ?? true,
    is_closed: holiday?.is_closed ?? true,
  });
  const set = <K extends keyof HolidayInput>(key: K, value: HolidayInput[K]) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const local: FieldErrors = {};
    if (!form.name.trim()) local.name = "Dê um nome ao feriado.";
    if (!form.date) local.date = "Escolha a data.";
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await save.mutateAsync({ holidayId: holiday?.id, data: { ...form, name: form.name.trim() } });
      toast.success("Feriado salvo.");
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar o feriado."));
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={holiday ? "Editar feriado" : "Novo feriado"}>
      <form onSubmit={(event) => void submit(event)} className="grid gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <Field label="Nome" required error={errors.name}>
            {(props) => <input {...props} autoFocus maxLength={80} placeholder="Aniversário da cidade" className={fieldControlClass} value={form.name} onChange={(e) => set("name", e.target.value)} />}
          </Field>
          <Field label="Data" required error={errors.date}>
            {(props) => <input {...props} type="date" className={fieldControlClass} value={form.date} onChange={(e) => set("date", e.target.value)} />}
          </Field>
        </div>
        <SwitchRow checked={form.repeats_yearly} onChange={(value) => set("repeats_yearly", value)} title="Repete todo ano" description="No mesmo dia e mês." />
        <SwitchRow checked={form.alert_on_booking} onChange={(value) => set("alert_on_booking", value)} title="Alertar ao agendar neste dia" description="Pede confirmação antes de salvar a sessão." />
        <SwitchRow checked={form.is_closed} onChange={(value) => set("is_closed", value)} title="Clínica fechada" description="Tira o dia da agenda online e dos horários sugeridos." />
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={save.isPending}>
            Salvar feriado
          </Button>
        </div>
      </form>
    </Modal>
  );
}
