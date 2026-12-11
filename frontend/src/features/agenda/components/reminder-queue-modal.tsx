"use client";

import { useState } from "react";
import { AlertCircle, BellRing, RotateCw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ChipGroup } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { useAppointmentReminders, useCancelReminder } from "../hooks/use-agenda";
import type { AppointmentReminder } from "../types";
import { formatDateTime } from "./agenda-ui";

type StatusFilter = "pending" | "sent" | "failed" | "cancelled";

const STATUS_TONE: Record<AppointmentReminder["status"], string> = {
  pending: "bg-warning/15 text-warning",
  sent: "bg-success/15 text-success",
  failed: "bg-danger/15 text-danger",
  cancelled: "bg-secondary text-muted-foreground",
};

/** Fila de lembretes por WhatsApp criados pelas sessões da agenda. */
export function ReminderQueueModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [status, setStatus] = useState<StatusFilter>("pending");
  const query = useAppointmentReminders(open ? { status, page_size: 50 } : undefined);
  const cancel = useCancelReminder();
  const items = query.data?.results ?? [];

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Fila de lembretes"
      description="Lembretes por WhatsApp agendados para as próximas sessões."
      className="max-w-2xl"
    >
      <div className="space-y-4">
        <ChipGroup<StatusFilter>
          label="Situação do lembrete"
          value={status}
          onChange={setStatus}
          options={[
            { value: "pending", label: "Na fila" },
            { value: "sent", label: "Enviados" },
            { value: "failed", label: "Com falha" },
            { value: "cancelled", label: "Cancelados" },
          ]}
        />
        {query.isLoading ? (
          <div aria-busy="true" className="space-y-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-14 animate-pulse rounded-xl bg-secondary" />
            ))}
          </div>
        ) : query.isError ? (
          <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center text-sm">
            <AlertCircle aria-hidden="true" className="size-6 text-danger" />
            Não foi possível carregar a fila.
            <Button size="sm" variant="outline" leftIcon={<RotateCw className="size-3.5" />} onClick={() => query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <BellRing aria-hidden="true" className="size-6" />
            {status === "pending"
              ? "Nenhum lembrete na fila. Marque “Enviar lembrete automático” ao agendar uma sessão."
              : "Nada por aqui."}
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.patient_name}</p>
                  <p className="text-xs text-muted-foreground">
                    Sessão {formatDateTime(item.appointment_start)} · envio {formatDateTime(item.scheduled_for)}
                    {item.recipient_masked ? ` · ${item.recipient_masked}` : ""}
                  </p>
                </div>
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_TONE[item.status])}>
                  {item.status_display}
                </span>
                {item.status === "pending" ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Tirar da fila o lembrete de ${item.patient_name}`}
                    data-hint="Tirar da fila"
                    onClick={() => cancel.mutate(item.id)}
                    disabled={cancel.isPending}
                  >
                    <X className="size-4" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
