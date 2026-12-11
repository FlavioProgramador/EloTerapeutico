"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, BellOff, FilePlus2, FileText, Hourglass, Repeat2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useOrganization } from "@/contexts/organization";
import { useWhatsApp } from "@/features/settings/whatsapp";
import { can } from "@/features/organizations/capabilities";
import { cn } from "@/lib/utils";
import { sessionDocumentUrl } from "@/features/documents/session-document";
import {
  useAppointment,
  useAppointmentTransition,
  useApplyRecurrenceChange,
  useCancelAppointmentScope,
} from "../hooks/use-agenda";
import type { AgendaAppointment, AppointmentReminder, RecurrenceScope } from "../types";
import { Field, StatusBadge, fieldClass, formatDateTime } from "./agenda-ui";
import { FillSlotModal } from "./fill-slot-modal";
import { PatientResponseNote } from "./patient-response-note";

const SCOPES: Array<{ value: RecurrenceScope; label: string; hint: string }> = [
  { value: "occurrence", label: "Só esta sessão", hint: "As outras continuam como estão." },
  { value: "following", label: "Esta e as seguintes", hint: "As anteriores não mudam." },
  { value: "all", label: "Todas da série", hint: "Só as que ainda não aconteceram." },
];

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function ScopePicker({
  value,
  onChange,
  name,
}: {
  value: RecurrenceScope;
  onChange: (value: RecurrenceScope) => void;
  name: string;
}) {
  return (
    <fieldset className="grid gap-1.5 sm:grid-cols-3">
      <legend className="sr-only">Aplicar em</legend>
      {SCOPES.map((scope) => (
        <label
          key={scope.value}
          className={cn(
            "flex cursor-pointer flex-col rounded-lg border px-3 py-2 text-sm transition",
            value === scope.value ? "border-primary bg-primary/5" : "border-border hover:bg-secondary/50",
          )}
        >
          <span className="flex items-center gap-2 font-medium">
            <input
              type="radio"
              name={name}
              checked={value === scope.value}
              onChange={() => onChange(scope.value)}
              className="accent-[hsl(var(--primary))]"
            />
            {scope.label}
          </span>
          <span className="mt-0.5 text-xs text-muted-foreground">{scope.hint}</span>
        </label>
      ))}
    </fieldset>
  );
}

function ReminderLine({
  reminders,
  loading,
  automatic,
}: {
  reminders?: AppointmentReminder[];
  loading: boolean;
  /** O lembrete de Configurações, WhatsApp, está ligado para a clínica. */
  automatic: boolean;
}) {
  if (loading) {
    return <p className="h-5 w-48 animate-pulse rounded bg-secondary" aria-label="Carregando lembrete" />;
  }
  const reminder =
    reminders?.find((item) => item.status === "pending") ?? reminders?.[reminders.length - 1];
  if (!reminder) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <BellOff aria-hidden="true" className="size-4" />
        {automatic ? "Lembrete por WhatsApp pela configuração da clínica." : "Sem lembrete por WhatsApp para esta sessão."}
      </p>
    );
  }
  const labels: Record<AppointmentReminder["status"], string> = {
    pending: `Na fila para ${formatDateTime(reminder.scheduled_for)}`,
    sent: `Enviado em ${reminder.sent_at ? formatDateTime(reminder.sent_at) : "—"}`,
    failed: "Falhou no envio",
    cancelled: "Cancelado",
  };
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <Bell aria-hidden="true" className="size-4 text-primary" />
      Lembrete por WhatsApp: {labels[reminder.status]}
      {reminder.recipient_masked ? (
        <span className="text-xs text-muted-foreground">({reminder.recipient_masked})</span>
      ) : null}
    </p>
  );
}

export function AppointmentDetailModal({
  appointment,
  onClose,
}: {
  appointment?: AgendaAppointment;
  onClose: () => void;
}) {
  if (!appointment) return null;
  return <DetailContent key={appointment.id} appointment={appointment} onClose={onClose} />;
}

function DetailContent({ appointment, onClose }: { appointment: AgendaAppointment; onClose: () => void }) {
  const transition = useAppointmentTransition();
  const cancelScope = useCancelAppointmentScope();
  const applyChange = useApplyRecurrenceChange();
  const detail = useAppointment(appointment.id);
  const { activeMembership } = useOrganization();
  const [filling, setFilling] = useState(false);
  // Horário que vagou (ou vai vagar): cancelada, ou o paciente avisou que não vai / quer remarcar.
  const current = detail.data ?? appointment;
  const [openedAt] = useState(() => Date.now());
  const future = new Date(appointment.start_time).getTime() > openedAt;
  const canFill =
    future &&
    can(activeMembership, "scheduling.view") &&
    (appointment.status === "cancelled" ||
      current.patient_response === "cancel_requested" ||
      current.patient_response === "reschedule_requested");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [mode, setMode] = useState<"view" | "cancel" | "edit">("view");
  const [reason, setReason] = useState("");
  const [cancelScopeValue, setCancelScopeValue] = useState<RecurrenceScope>("occurrence");
  const [editScope, setEditScope] = useState<RecurrenceScope>("occurrence");
  const [time, setTime] = useState(() => timeFormat.format(new Date(appointment.start_time)));
  const [duration, setDuration] = useState(String(appointment.duration_minutes || 50));
  const recurrenceId = appointment.recurrence;
  const open = appointment.status === "scheduled" || appointment.status === "confirmed";
  const cancelling: RecurrenceScope = recurrenceId ? cancelScopeValue : "occurrence";
  const whatsapp = useWhatsApp();
  const automaticReminder =
    open && future && Boolean(whatsapp.data?.messages.some((item) => item.enabled && item.key.startsWith("reminder")));
  const canNotify =
    cancelling === "occurrence" && Boolean(whatsapp.data?.messages.find((item) => item.key === "cancel")?.enabled);
  const [notify, setNotify] = useState(true);

  function run(action: "confirm" | "complete" | "mark-no-show") {
    setPendingAction(action);
    transition.mutate(
      { id: appointment.id, action },
      { onSuccess: onClose, onSettled: () => setPendingAction(null) },
    );
  }

  function confirmCancel() {
    cancelScope.mutate(
      { id: appointment.id, reason: reason.trim(), scope: cancelling, notify: canNotify && notify },
      { onSuccess: onClose },
    );
  }

  function confirmEdit() {
    if (!recurrenceId) return;
    applyChange.mutate(
      {
        recurrenceId,
        scope: editScope,
        occurrence_id: appointment.id,
        changes: { start_time: time, duration_minutes: Number(duration) },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Detalhes da consulta"
      description={`${appointment.patient_name} · ${formatDateTime(appointment.start_time)}`}
      className="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-4">
          <div>
            <strong className="block">{appointment.patient_name}</strong>
            <span className="text-sm text-muted-foreground">
              {appointment.type_display} · {appointment.modality_display}
            </span>
            {recurrenceId ? (
              <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <Repeat2 aria-hidden="true" className="size-3.5" /> Faz parte de uma série recorrente
              </span>
            ) : null}
          </div>
          <StatusBadge status={appointment.status} />
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Info label="Profissional" value={appointment.therapist_name} />
          <Info label="Duração" value={appointment.duration_display} />
          <Info label="Sala" value={appointment.room_name || "Sem sala"} />
          <Info
            label="Valor"
            value={Number(appointment.session_value).toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}
          />
        </dl>
        <PatientResponseNote appointment={detail.data ?? appointment} />
        {canFill && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/5 p-3 text-sm">
            <p className="min-w-0 flex-1">
              <strong className="block font-medium">
                {appointment.status === "cancelled" ? "Este horário está livre" : "Este horário pode vagar"}
              </strong>
              <span className="text-xs text-muted-foreground">Veja quem da lista de espera combina e ofereça a vaga.</span>
            </p>
            <Button size="sm" variant="outline" onClick={() => setFilling(true)} leftIcon={<Hourglass className="h-4 w-4" />}>
              Encaixar da lista
            </Button>
          </div>
        )}
        <ReminderLine reminders={detail.data?.reminders} loading={detail.isLoading} automatic={automaticReminder} />
        {detail.data?.notes ? (
          <div className="rounded-lg bg-secondary/30 p-3 text-sm">
            <strong className="mb-1 block text-xs">Observações</strong>
            {detail.data.notes}
          </div>
        ) : null}

        {mode === "cancel" && (
          <div className="space-y-3 rounded-lg border border-danger/30 bg-danger/5 p-3">
            {recurrenceId ? <ScopePicker name="cancel-scope" value={cancelScopeValue} onChange={setCancelScopeValue} /> : null}
            <Field label="Motivo do cancelamento *">
              <input
                autoFocus
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Ex.: paciente pediu para desmarcar"
                className={fieldClass}
              />
            </Field>
            {canNotify ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
                Avisar o paciente por WhatsApp (o motivo não vai na mensagem)
              </label>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setMode("view")} disabled={cancelScope.isPending}>
                Voltar
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={confirmCancel}
                isLoading={cancelScope.isPending}
                disabled={!reason.trim()}
              >
                Confirmar cancelamento
              </Button>
            </div>
          </div>
        )}

        {mode === "edit" && recurrenceId && (
          <div className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
            <ScopePicker name="edit-scope" value={editScope} onChange={setEditScope} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Novo horário">
                <input type="time" value={time} onChange={(event) => setTime(event.target.value)} className={fieldClass} />
              </Field>
              <Field label="Duração">
                <select value={duration} onChange={(event) => setDuration(event.target.value)} className={fieldClass}>
                  {[...new Set([30, 45, 50, 60, 90, 120, Number(duration)])]
                    .sort((a, b) => a - b)
                    .map((value) => (
                      <option key={value} value={value}>
                        {value} min
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setMode("view")} disabled={applyChange.isPending}>
                Voltar
              </Button>
              <Button size="sm" onClick={confirmEdit} isLoading={applyChange.isPending} disabled={!time}>
                Salvar alteração
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          {/* Recepção e financeiro não acessam prontuário (o backend também bloqueia). */}
          {can(activeMembership, "records.view") && (
            <Link
              href={`/dashboard/records/${appointment.patient}`}
              className="mr-auto inline-flex h-9 items-center gap-2 rounded-full px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <FileText className="size-4" aria-hidden="true" />
              Abrir prontuário
            </Link>
          )}
          {mode === "view" && open && (
            <>
              <Button size="sm" variant="outline" onClick={() => setMode("cancel")}>
                Cancelar
              </Button>
              {recurrenceId ? (
                <Button size="sm" variant="outline" onClick={() => setMode("edit")}>
                  Alterar horário
                </Button>
              ) : null}
            </>
          )}
          {mode === "view" && appointment.status === "scheduled" && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => run("mark-no-show")}
                isLoading={pendingAction === "mark-no-show"}
                disabled={transition.isPending}
              >
                Marcar falta
              </Button>
              <Button
                size="sm"
                onClick={() => run("confirm")}
                isLoading={pendingAction === "confirm"}
                disabled={transition.isPending}
              >
                Confirmar
              </Button>
            </>
          )}
          {mode === "view" && appointment.status === "confirmed" && (
            <Button
              size="sm"
              onClick={() => run("complete")}
              isLoading={pendingAction === "complete"}
              disabled={transition.isPending}
            >
              Marcar realizada
            </Button>
          )}
          {/* Documento desta sessão (declaração de comparecimento, recibo); o backend confere de novo. */}
          {mode === "view" &&
            appointment.status === "completed" &&
            can(activeMembership, "documents.manage") &&
            can(activeMembership, "documents.view_issued") && (
              <Link
                href={sessionDocumentUrl(appointment.patient, appointment.id)}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <FilePlus2 className="size-4" aria-hidden="true" />
                Gerar documento
              </Link>
            )}
        </div>
      </div>
      <FillSlotModal
        slot={
          filling
            ? {
                start_time: appointment.start_time,
                end_time: appointment.end_time,
                therapist: appointment.therapist,
                modality: appointment.modality,
                session_value: appointment.session_value,
              }
            : null
        }
        onClose={() => setFilling(false)}
      />
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <dt className="text-xs font-semibold uppercase text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium">{value}</dd>
    </div>
  );
}
