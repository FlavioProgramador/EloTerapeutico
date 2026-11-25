"use client";

import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Modal } from "@/components/ui/modal";
import { usePatients } from "@/features/patients/hooks/use-patients";
import { cn } from "@/lib/utils";
import {
  useAppointmentTransition,
  useAppointments,
  useRooms,
  useScheduleBlocks,
} from "../hooks/use-agenda";
import {
  addDays,
  periodBounds,
  startOfWeek,
  toDateInput,
} from "../lib/calendar.mjs";
import type { AgendaAppointment, AppointmentFilters } from "../types";
import {
  Field,
  FilterSelect,
  StatusBadge,
  formatDateTime,
  fieldClass,
} from "./agenda-ui";
import { DayView, MonthView, STATUS_COLOR, WeekView } from "./calendar-views";

const LEGEND: Array<[string, string]> = [
  ["confirmed", "Confirmada"],
  ["scheduled", "Sem confirmação"],
  ["completed", "Realizada"],
  ["missed", "Falta"],
];

export type AgendaView = "day" | "week" | "month";

export function AgendaCalendarPanel({
  selectedDate,
  view,
  onDateChange,
  onViewChange,
  onNewAppointment,
}: {
  selectedDate: Date;
  view: AgendaView;
  onDateChange: (date: Date) => void;
  onViewChange: (view: AgendaView) => void;
  onNewAppointment: (date: Date, time?: string) => void;
}) {
  const [patient, setPatient] = useState("");
  const [room, setRoom] = useState("");
  const [modality, setModality] = useState("");
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState<AgendaAppointment>();
  const bounds = periodBounds(selectedDate, view);
  const filters: AppointmentFilters = {
    start_time_gte: bounds.start.toISOString(),
    start_time_lte: bounds.end.toISOString(),
    patient: patient ? Number(patient) : undefined,
    room: room ? Number(room) : undefined,
    modality: modality || undefined,
    status: status || undefined,
    page_size: 100,
  };
  const { data: page, isLoading } = useAppointments(filters);
  const { data: blockPage } = useScheduleBlocks({
    start_time_gte: bounds.start.toISOString(),
    start_time_lte: bounds.end.toISOString(),
    page_size: 100,
  });
  const { data: patientsPage } = usePatients({
    status: "active",
    page_size: 100,
  });
  const { data: rooms = [] } = useRooms();
  const appointments = page?.results || [];
  const blocks = blockPage?.results || [];
  const patients = patientsPage?.results || [];

  const periodLabel = useMemo(() => {
    if (view === "month") {
      const label = selectedDate.toLocaleDateString("pt-BR", {
        month: "long",
        year: "numeric",
      });
      return label.charAt(0).toUpperCase() + label.slice(1);
    }
    if (view === "week") {
      const start = startOfWeek(selectedDate);
      const end = addDays(start, 6);
      return `${start.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "short",
      })} – ${end.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })}`;
    }
    const label = selectedDate.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "2-digit",
      month: "long",
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [selectedDate, view]);
  const todayMonth = new Date().toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");

  function navigate(direction: number) {
    if (view === "month") {
      onDateChange(
        new Date(
          selectedDate.getFullYear(),
          selectedDate.getMonth() + direction,
          1,
        ),
      );
    } else {
      onDateChange(
        addDays(selectedDate, direction * (view === "week" ? 7 : 1)),
      );
    }
  }

  function exportCsv() {
    const header = [
      "Data",
      "Início",
      "Fim",
      "Paciente",
      "Profissional",
      "Modalidade",
      "Status",
      "Sala",
    ];
    const rows = appointments.map((item) => [
      toDateInput(item.start_time),
      new Date(item.start_time).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      new Date(item.end_time).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      item.patient_name,
      item.therapist_name,
      item.modality_display,
      item.status_display,
      item.room_name || "Sem sala",
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","),
      )
      .join("\n");
    const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `agenda-${toDateInput(selectedDate)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Agenda exportada.");
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3.5 px-[18px] py-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <div aria-hidden="true" className="w-[58px] shrink-0 overflow-hidden rounded-xl border border-border bg-secondary text-center">
            <span className="block pb-px pt-[3px] font-mono text-xs font-medium text-muted-foreground">
              {todayMonth}
            </span>
            <b className="mx-[3px] mb-[3px] block rounded-[10px] bg-card py-0.5 text-xl font-semibold">{new Date().getDate()}</b>
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-medium tracking-[-0.02em]">{periodLabel}</h2>
            <p className="text-[13px] text-muted-foreground">
              {isLoading
                ? "Carregando sessões"
                : `${appointments.length} ${appointments.length === 1 ? "sessão" : "sessões"} no período`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-full border border-border bg-card">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Período anterior"
              className="grid h-[38px] w-10 place-items-center transition hover:bg-secondary"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => onDateChange(new Date())}
              className="h-[38px] border-x border-border px-3.5 text-sm font-medium transition hover:bg-secondary"
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={() => navigate(1)}
              aria-label="Próximo período"
              className="grid h-[38px] w-10 place-items-center transition hover:bg-secondary"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <SegmentedTabs
            ariaLabel="Visualização"
            variant="filter"
            value={view}
            onChange={onViewChange}
            items={[
              { id: "day", label: "Dia" },
              { id: "week", label: "Semana" },
              { id: "month", label: "Mês" },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-[18px] py-3">
        <FilterSelect value={patient} onChange={setPatient} label="Paciente">
          <option value="">Paciente: todos</option>
          {patients.map((item) => (
            <option key={item.id} value={item.id}>
              {item.social_name || item.full_name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={room} onChange={setRoom} label="Sala">
          <option value="">Sala: todas</option>
          {rooms.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={modality} onChange={setModality} label="Modalidade">
          <option value="">Modalidade: todas</option>
          <option value="in_person">Presencial</option>
          <option value="online">Online</option>
          <option value="hybrid">Híbrida</option>
        </FilterSelect>
        <FilterSelect value={status} onChange={setStatus} label="Situação">
          <option value="">Situação: todas</option>
          <option value="scheduled">Sem confirmação</option>
          <option value="confirmed">Confirmada</option>
          <option value="completed">Realizada</option>
          <option value="missed">Falta</option>
          <option value="cancelled">Cancelada</option>
        </FilterSelect>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <ul className="flex flex-wrap gap-3 text-[12.5px] text-muted-foreground" aria-label="Legenda das cores">
            {LEGEND.map(([key, text]) => (
              <li key={key} className="inline-flex items-center gap-1.5">
                <i aria-hidden="true" className={cn("size-[7px] rounded-full", STATUS_COLOR[key])} />
                {text}
              </li>
            ))}
          </ul>
          <Button size="sm" variant="outline" leftIcon={<Download className="size-3.5" />} onClick={exportCsv}>
            Exportar
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto border-t border-border">
        {isLoading ? (
          <div aria-busy="true" aria-label="Carregando agenda" className="grid grid-cols-7 gap-2 p-[18px]">
            {Array.from({ length: 35 }, (_, index) => (
              <div key={index} className="h-16 animate-pulse rounded-[14px] bg-secondary sm:h-[112px]" />
            ))}
          </div>
        ) : view === "month" ? (
          <MonthView
            currentDate={selectedDate}
            appointments={appointments}
            blocks={blocks}
            onSelectDate={(date) => {
              onDateChange(date);
              onViewChange("day");
            }}
            onSelectAppointment={setDetail}
            onNewAppointment={onNewAppointment}
          />
        ) : view === "week" ? (
          <WeekView
            currentDate={selectedDate}
            appointments={appointments}
            blocks={blocks}
            onNewAppointment={onNewAppointment}
            onSelectAppointment={setDetail}
          />
        ) : (
          <DayView
            currentDate={selectedDate}
            appointments={appointments}
            blocks={blocks}
            onNewAppointment={onNewAppointment}
            onSelectAppointment={setDetail}
          />
        )}
      </div>

      <AppointmentDetailModal
        appointment={detail}
        onClose={() => setDetail(undefined)}
      />
    </section>
  );
}

function AppointmentDetailModal({
  appointment,
  onClose,
}: {
  appointment?: AgendaAppointment;
  onClose: () => void;
}) {
  const transition = useAppointmentTransition();
  const [reason, setReason] = useState("");
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  if (!appointment) return null;

  function run(action: "confirm" | "cancel" | "complete" | "mark-no-show") {
    setPendingAction(action);
    transition.mutate(
      {
        id: appointment!.id,
        action,
        payload:
          action === "cancel" ? { cancellation_reason: reason } : undefined,
      },
      {
        onSuccess: onClose,
        onSettled: () => setPendingAction(null),
      },
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Detalhes da consulta"
      description={`${appointment.patient_name} · ${formatDateTime(appointment.start_time)}`}
      className="max-w-lg"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-4">
          <div>
            <strong className="block">{appointment.patient_name}</strong>
            <span className="text-sm text-muted-foreground">
              {appointment.type_display} · {appointment.modality_display}
            </span>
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
        {appointment.notes && (
          <div className="rounded-lg bg-secondary/30 p-3 text-sm">
            <strong className="mb-1 block text-xs">Observações</strong>
            {appointment.notes}
          </div>
        )}
        {appointment.status === "scheduled" && (
          <Field label="Motivo do cancelamento">
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Obrigatório apenas ao cancelar"
              className={fieldClass}
            />
          </Field>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Link
            href={`/dashboard/records/${appointment.patient}`}
            className="mr-auto inline-flex h-9 items-center gap-2 rounded-full px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <FileText className="size-4" aria-hidden="true" />
            Abrir prontuário
          </Link>
          {appointment.status === "scheduled" && (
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
                variant="outline"
                onClick={() => run("cancel")}
                isLoading={pendingAction === "cancel"}
                disabled={transition.isPending || !reason.trim()}
              >
                Cancelar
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
          {appointment.status === "confirmed" && (
            <Button
              size="sm"
              onClick={() => run("complete")}
              isLoading={pendingAction === "complete"}
              disabled={transition.isPending}
            >
              Marcar realizada
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <dt className="text-xs font-semibold uppercase text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 font-medium">{value}</dd>
    </div>
  );
}
