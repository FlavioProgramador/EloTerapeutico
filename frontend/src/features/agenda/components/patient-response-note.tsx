import { CalendarCheck, CalendarClock, CalendarX } from "lucide-react";

import { cn } from "@/lib/utils";

import type { AgendaAppointment } from "../types";

const LOOK = {
  confirmed: { icon: CalendarCheck, box: "border-success/30 bg-success-soft/50", text: "text-success" },
  reschedule_requested: { icon: CalendarClock, box: "border-warning/35 bg-warning-soft/60", text: "text-warning" },
  cancel_requested: { icon: CalendarX, box: "border-danger/30 bg-danger-soft/50", text: "text-danger" },
} as const;

const when = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** O que o paciente respondeu pelo link do lembrete, com o recado, se houver. */
export function PatientResponseNote({ appointment }: { appointment: AgendaAppointment }) {
  const response = appointment.patient_response;
  if (!response) return null;
  const look = LOOK[response];
  const Icon = look.icon;
  const needsAction = response !== "confirmed";
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border p-3 text-sm", look.box)}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", look.text)} aria-hidden="true" />
      <div className="min-w-0">
        <strong className="block font-medium">
          {appointment.patient_response_display}
          {appointment.patient_response_at ? (
            <span className="font-normal text-muted-foreground"> · {when.format(new Date(appointment.patient_response_at))}</span>
          ) : null}
        </strong>
        {appointment.patient_response_note ? (
          <p className="mt-1 break-words text-[13px]">“{appointment.patient_response_note}”</p>
        ) : null}
        {needsAction ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {response === "reschedule_requested"
              ? "Combine um novo horário com o paciente e use Remarcar."
              : "Se for o caso, cancele a sessão para liberar o horário."}
          </p>
        ) : null}
      </div>
    </div>
  );
}
