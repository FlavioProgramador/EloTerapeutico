"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { usePatients } from "@/features/patients/hooks/use-patients";
import { cn } from "@/lib/utils";
import {
  useAgendaSettings,
  useAppointment,
  useAppointments,
  useRooms,
  useScheduleBlocks,
  useUpdateAgendaSettings,
} from "../hooks/use-agenda";
import { visibleAppointments } from "../lib/agenda-rules";
import {
  addDays,
  periodBounds,
  startOfWeek,
  toDateInput,
} from "../lib/calendar.mjs";
import type { AgendaAppointment, AgendaView, AppointmentFilters } from "../types";
import { FilterSelect } from "./agenda-ui";
import { AppointmentDetailModal } from "./appointment-detail-modal";
import { ReminderQueueModal } from "./reminder-queue-modal";
import {
  DEFAULT_DISPLAY,
  DayView,
  MonthView,
  STATUS_COLOR,
  WeekView,
  type CalendarDisplay,
} from "./calendar-views";

const LEGEND: Array<[string, string]> = [
  ["confirmed", "Confirmada"],
  ["scheduled", "Sem confirmação"],
  ["completed", "Realizada"],
  ["missed", "Falta"],
];

export type { AgendaView };

export function AgendaCalendarPanel({
  selectedDate,
  view,
  onDateChange,
  onViewChange,
  onNewAppointment,
  onOpenPreferences,
}: {
  selectedDate: Date;
  view: AgendaView;
  onDateChange: (date: Date) => void;
  onViewChange: (view: AgendaView) => void;
  onNewAppointment: (date: Date, time?: string) => void;
  onOpenPreferences: () => void;
}) {
  const { data: settings } = useAgendaSettings();
  const updateSettings = useUpdateAgendaSettings({ silent: true });
  const prefs = settings?.preferences;
  const display: CalendarDisplay = prefs
    ? {
        weekStartsOn: prefs.week_starts_on,
        startHour: settings?.clinic?.day_start_hour ?? prefs.day_start_hour,
        endHour: settings?.clinic?.day_end_hour ?? prefs.day_end_hour,
        gridMinutes: settings?.clinic?.grid_minutes ?? 60,
        compact: prefs.compact,
      }
    : DEFAULT_DISPLAY;
  const hidePast = prefs?.hide_past ?? false;
  const [patient, setPatient] = useState("");
  const [room, setRoom] = useState("");
  const [modality, setModality] = useState("");
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState<AgendaAppointment>();
  const [remindersOpen, setRemindersOpen] = useState(false);

  // "?appointment=<id>" (links da visão geral e dos avisos) abre a sessão direto.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const linkedId = Number(searchParams.get("appointment")) || undefined;
  const linked = useAppointment(linkedId);
  const [handledLink, setHandledLink] = useState<number>();
  if (linked.data && linkedId && handledLink !== linkedId) {
    setHandledLink(linkedId);
    setDetail(linked.data);
  }
  const linkedDate = linked.data?.start_time;
  useEffect(() => {
    if (!linkedDate) return;
    const date = new Date(linkedDate);
    if (toDateInput(date) !== toDateInput(selectedDate)) onDateChange(date);
    // Só ao chegar pelo link: depois a pessoa navega livremente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedDate]);

  function closeDetail() {
    setDetail(undefined);
    if (!searchParams.get("appointment")) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("appointment");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }
  const bounds = periodBounds(selectedDate, view, display.weekStartsOn);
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
  const allAppointments = useMemo(() => page?.results || [], [page]);
  const appointments = useMemo(
    () =>
      visibleAppointments(allAppointments, {
        hidePast,
        showCancelled: prefs?.show_cancelled ?? true,
        statusFilter: status,
      }),
    [allAppointments, hidePast, prefs?.show_cancelled, status],
  );
  const hiddenCount = allAppointments.length - appointments.length;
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
      const start = startOfWeek(selectedDate, display.weekStartsOn);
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
  }, [selectedDate, view, display.weekStartsOn]);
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
                : `${appointments.length} ${appointments.length === 1 ? "sessão" : "sessões"} no período${
                    hiddenCount ? ` · ${hiddenCount} ${hiddenCount === 1 ? "oculta" : "ocultas"}` : ""
                  }`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-full border border-border bg-card">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Período anterior"
              data-hint="Anterior"
              data-hint-side="bottom"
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
              data-hint="Próximo"
              data-hint-side="bottom"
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
          <Button
            size="sm"
            variant={hidePast ? "primary" : "outline"}
            aria-pressed={hidePast}
            leftIcon={hidePast ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            onClick={() => updateSettings.mutate({ preferences: { hide_past: !hidePast } })}
            disabled={!settings}
            title={hidePast ? "Mostrar de novo as sessões que já passaram" : "Esconder as sessões que já terminaram"}
          >
            {hidePast ? "Passadas ocultas" : "Ocultar passadas"}
          </Button>
          <Button size="sm" variant="outline" leftIcon={<Download className="size-3.5" />} onClick={exportCsv}>
            Exportar
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label="Fila de lembretes"
            data-hint="Fila de lembretes"
            data-hint-side="bottom"
            onClick={() => setRemindersOpen(true)}
          >
            <BellRing className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label="Preferências da agenda"
            data-hint="Preferências"
            data-hint-side="bottom"
            onClick={onOpenPreferences}
          >
            <SlidersHorizontal className="size-4" />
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
            display={display}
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
            display={display}
            currentDate={selectedDate}
            appointments={appointments}
            blocks={blocks}
            onNewAppointment={onNewAppointment}
            onSelectAppointment={setDetail}
          />
        ) : (
          <DayView
            display={display}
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
        onClose={closeDetail}
      />
      <ReminderQueueModal open={remindersOpen} onClose={() => setRemindersOpen(false)} />
    </section>
  );
}
