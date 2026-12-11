"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  CalendarPlus,
  CalendarSync,
  Hourglass,
  LockKeyhole,
  Package,
  Plus,
  Repeat2,
  Video,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { useAgendaSettings } from "../hooks/use-agenda";
import { AgendaCalendarPanel, type AgendaView } from "./agenda-calendar-panel";
import { AgendaPreferencesModal } from "./agenda-preferences-modal";
import { AwaitingOutcomePanel } from "./awaiting-outcome-panel";
import { AppointmentModal } from "./appointment-modal";
import { CalendarSyncPanel } from "./calendar-sync-panel";
import { OnlineBookingPanel } from "./online-booking-panel";
import { PackagesPanel } from "./packages-panel";
import { RecurrencesPanel } from "./recurrences-panel";
import { ScheduleBlockModal } from "./schedule-block-modal";
import { TelemedicinePanel } from "./telemedicine-panel";
import { WaitlistPanel } from "./waitlist-panel";
import { toDateInput } from "../lib/calendar.mjs";

export type AgendaTab = "agenda" | "waitlist" | "booking" | "calendars" | "recurrences" | "packages" | "telemedicine";

const tabs = [
  {
    id: "agenda" as const,
    label: "Calendário",
    href: "/dashboard/agenda",
    icon: CalendarDays,
  },
  {
    id: "waitlist" as const,
    label: "Lista de espera",
    href: "/dashboard/agenda/lista-de-espera",
    icon: Hourglass,
  },
  {
    id: "booking" as const,
    label: "Agendamento online",
    href: "/dashboard/agenda/agendamento-online",
    icon: CalendarPlus,
  },
  {
    id: "calendars" as const,
    label: "Calendários",
    href: "/dashboard/agenda/calendarios",
    icon: CalendarSync,
  },
  {
    id: "recurrences" as const,
    label: "Recorrências",
    href: "/dashboard/agenda/recurrences",
    icon: Repeat2,
  },
  {
    id: "packages" as const,
    label: "Pacotes",
    href: "/dashboard/agenda/packages",
    icon: Package,
  },
  {
    id: "telemedicine" as const,
    label: "Telemedicina",
    href: "/dashboard/agenda/atendimento-online",
    icon: Video,
  },
];

export function AgendaWorkspace({
  initialTab = "agenda",
}: {
  initialTab?: AgendaTab;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = useMemo<AgendaTab>(() => {
    if (pathname.endsWith("/recurrences")) return "recurrences";
    if (pathname.endsWith("/packages")) return "packages";
    if (pathname.endsWith("/atendimento-online")) return "telemedicine";
    if (pathname.endsWith("/lista-de-espera")) return "waitlist";
    if (pathname.endsWith("/agendamento-online")) return "booking";
    if (pathname.endsWith("/calendarios")) return "calendars";
    return initialTab;
  }, [initialTab, pathname]);

  const dateParam = searchParams.get("date");
  const viewParam = searchParams.get("view") as AgendaView | null;
  const [selectedDate, setSelectedDate] = useState(() => {
    const parsed = dateParam ? new Date(`${dateParam}T12:00:00`) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  });
  const [view, setView] = useState<AgendaView>(() =>
    viewParam === "day" || viewParam === "week" || viewParam === "month"
      ? viewParam
      : "month",
  );
  // `?nova=1` (botão "Nova sessão" do topo) abre o formulário direto.
  const [appointmentOpen, setAppointmentOpen] = useState(
    () => searchParams.get("nova") === "1",
  );
  const [blockOpen, setBlockOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [newAppointmentTime, setNewAppointmentTime] = useState("09:00");

  useEffect(() => {
    if (searchParams.get("nova") !== "1") return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("nova");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  // Sem ?view= na URL, a agenda abre na visão padrão escolhida nas preferências.
  const { data: settings } = useAgendaSettings();
  const preferredView = settings?.preferences.default_view;
  const [appliedPreferredView, setAppliedPreferredView] = useState(false);
  if (preferredView && !appliedPreferredView) {
    setAppliedPreferredView(true);
    if (!viewParam && preferredView !== view) setView(preferredView);
  }

  function updateQuery(date: Date, nextView: AgendaView) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("date", toDateInput(date));
    params.set("view", nextView);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function changeDate(date: Date) {
    setSelectedDate(date);
    updateQuery(date, view);
  }

  function changeView(nextView: AgendaView) {
    setView(nextView);
    updateQuery(selectedDate, nextView);
  }

  function openAppointment(date = selectedDate, time = "09:00") {
    setSelectedDate(date);
    setNewAppointmentTime(time);
    setAppointmentOpen(true);
  }

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Agenda"
        description="Sessões, recorrências, pacotes e atendimentos online em um só lugar."
        actions={
          <>
            <Button
              variant="outline"
              leftIcon={<LockKeyhole className="size-4" />}
              onClick={() => setBlockOpen(true)}
            >
              Bloquear horário
            </Button>
            <Button leftIcon={<Plus className="size-4" />} onClick={() => openAppointment()}>
              Nova consulta
            </Button>
          </>
        }
      />

      <SegmentedTabs
        ariaLabel="Seções da agenda"
        variant="filter"
        value={tab}
        items={tabs.map(({ id, label, href, icon }) => ({ id, label, href, icon }))}
      />

      {tab === "agenda" && <AwaitingOutcomePanel />}
      {tab === "agenda" && (
        <AgendaCalendarPanel
          selectedDate={selectedDate}
          view={view}
          onDateChange={changeDate}
          onViewChange={changeView}
          onNewAppointment={openAppointment}
          onOpenPreferences={() => setPreferencesOpen(true)}
        />
      )}
      {tab === "recurrences" && <RecurrencesPanel />}
      {tab === "packages" && <PackagesPanel />}
      {tab === "telemedicine" && <TelemedicinePanel />}
      {tab === "waitlist" && <WaitlistPanel />}
      {tab === "booking" && <OnlineBookingPanel />}
      {tab === "calendars" && <CalendarSyncPanel />}

      <AppointmentModal
        open={appointmentOpen}
        defaultDate={selectedDate}
        defaultTime={newAppointmentTime}
        onClose={() => setAppointmentOpen(false)}
        onOpenPreferences={() => setPreferencesOpen(true)}
      />
      <AgendaPreferencesModal
        open={preferencesOpen}
        onClose={() => setPreferencesOpen(false)}
      />
      <ScheduleBlockModal
        open={blockOpen}
        defaultDate={selectedDate}
        onClose={() => setBlockOpen(false)}
      />
    </div>
  );
}
