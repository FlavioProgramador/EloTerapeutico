"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { LockKeyhole, MapPin, Plus, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { orderedWeekdayLabels, visibleHours } from "../lib/agenda-rules";
import { addDays, buildMonthDays, isSameDay, startOfWeek } from "../lib/calendar.mjs";
import type { AgendaAppointment, ScheduleBlock } from "../types";
import { StatusBadge } from "./agenda-ui";

const weekdays = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Cor da situação: a mesma na legenda, nos pontos do mês e nas faixas da semana. */
export const STATUS_COLOR: Record<string, string> = {
  confirmed: "bg-brand",
  scheduled: "bg-warning",
  completed: "bg-success",
  missed: "bg-danger",
  cancelled: "bg-border-strong",
  rescheduled: "bg-border-strong",
};
const STATUS_BORDER: Record<string, string> = {
  confirmed: "border-l-brand",
  scheduled: "border-l-warning",
  completed: "border-l-success",
  missed: "border-l-danger",
  cancelled: "border-l-border-strong",
  rescheduled: "border-l-border-strong",
};

function byStart(left: AgendaAppointment, right: AgendaAppointment) {
  return +new Date(left.start_time) - +new Date(right.start_time);
}

/** Ajustes visuais vindos das preferências da agenda. */
export interface CalendarDisplay {
  weekStartsOn: 0 | 1;
  startHour: number;
  endHour: number;
  /** Intervalo clicável da grade, em minutos. */
  gridMinutes?: number;
  compact: boolean;
}

export const DEFAULT_DISPLAY: CalendarDisplay = { weekStartsOn: 0, startHour: 7, endHour: 21, compact: false };

/* ------------------------------------------------------------------ mês */

export function MonthView({
  currentDate,
  appointments,
  blocks,
  onSelectDate,
  onSelectAppointment,
  onNewAppointment,
  display = DEFAULT_DISPLAY,
}: {
  display?: CalendarDisplay;
  currentDate: Date;
  appointments: AgendaAppointment[];
  blocks: ScheduleBlock[];
  onSelectDate: (date: Date) => void;
  onSelectAppointment: (appointment: AgendaAppointment) => void;
  onNewAppointment: (date: Date, time?: string) => void;
}) {
  const reduce = useReducedMotion();
  const days = buildMonthDays(currentDate, display.weekStartsOn);
  const labels = orderedWeekdayLabels(display.weekStartsOn);
  const todayLabel = weekdays[new Date().getDay()];
  const today = new Date();
  const [open, setOpen] = useState<{ date: Date; rect: DOMRect } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const closeDay = () => {
    setOpen(null);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <div className="px-3 pb-4 pt-3 sm:px-[18px]">
      <div className="mb-2 grid grid-cols-7 gap-1.5 sm:gap-2" aria-hidden="true">
        {labels.map((weekday) => (
          <span
            key={weekday}
            className={cn(
              "rounded-full bg-secondary py-1.5 text-center text-xs font-medium text-muted-foreground max-sm:tracking-normal",
              weekday === todayLabel && "bg-card font-medium text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border-strong))]",
            )}
          >
            {weekday}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {days.map((date, index) => {
          const items = appointments.filter((item) => isSameDay(item.start_time, date)).sort(byStart);
          const blocked = blocks.some((item) => isSameDay(item.start_time, date));
          const inMonth = date.getMonth() === currentDate.getMonth();
          const isToday = isSameDay(date, today);
          const weekend = date.getDay() === 0 || date.getDay() === 6;
          const label = `${date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}, ${
            items.length ? `${items.length} ${items.length === 1 ? "sessão" : "sessões"}` : "sem sessões"
          }${blocked ? ", com horário bloqueado" : ""}`;
          return (
            <motion.button
              type="button"
              key={date.toISOString()}
              aria-label={label}
              onClick={(event) => {
                triggerRef.current = event.currentTarget;
                setOpen({ date, rect: event.currentTarget.getBoundingClientRect() });
              }}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: Math.min(index * 0.012, 0.4), ease: [0.2, 0.8, 0.2, 1] }}
              className={cn(
                "relative flex min-h-16 min-w-0 flex-col gap-1.5 rounded-[14px] border border-transparent p-1.5 text-left transition sm:p-2",
                display.compact ? "sm:min-h-[84px]" : "sm:min-h-[112px]",
                "hover:-translate-y-px hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                inMonth ? (weekend ? "bg-secondary/55" : "bg-secondary") : "border-dashed border-border bg-transparent text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-[26px] place-items-center rounded-full text-[13px] font-medium",
                  isToday && "bg-foreground text-background",
                  !isToday && date < today && "text-muted-foreground",
                )}
              >
                {date.getDate()}
              </span>
              <span className="hidden min-w-0 flex-col gap-1 sm:flex">
                {items.slice(0, display.compact ? 3 : 2).map((item) => (
                  <span
                    key={item.id}
                    className="flex min-w-0 items-center gap-1.5 rounded-[7px] border border-border bg-card px-1.5 py-[3px] text-xs"
                  >
                    <i aria-hidden="true" className={cn("size-[7px] shrink-0 rounded-full", STATUS_COLOR[item.status])} />
                    <b className="shrink-0 font-mono text-xs font-medium text-muted-foreground">
                      {time.format(new Date(item.start_time))}
                    </b>
                    <span className="truncate">{item.patient_name}</span>
                  </span>
                ))}
                {items.length > (display.compact ? 3 : 2) && (
                  <span className="pl-1 text-xs text-muted-foreground">+ {items.length - (display.compact ? 3 : 2)} mais</span>
                )}
                {blocked && (
                  <span className="flex items-center gap-1 pl-1 text-xs text-muted-foreground">
                    <LockKeyhole aria-hidden="true" className="size-3" /> Bloqueado
                  </span>
                )}
              </span>
              {items.length > 0 && (
                <span className="absolute bottom-1.5 right-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-foreground px-1 text-xs font-semibold text-background sm:hidden">
                  {items.length}
                </span>
              )}
            </motion.button>
          );
        })}
      </div>

      <AnimatePresence>
        {open && (
          <DayCard
            key={open.date.toISOString()}
            date={open.date}
            origin={open.rect}
            items={appointments.filter((item) => isSameDay(item.start_time, open.date)).sort(byStart)}
            blocked={blocks.some((item) => isSameDay(item.start_time, open.date))}
            onClose={closeDay}
            onSelectAppointment={(item) => {
              setOpen(null);
              onSelectAppointment(item);
            }}
            onNewAppointment={() => {
              setOpen(null);
              onNewAppointment(open.date);
            }}
            onOpenDay={() => {
              setOpen(null);
              onSelectDate(open.date);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/** O dia clicado cresce até virar um card com as sessões. */
function DayCard({
  date,
  origin,
  items,
  blocked,
  onClose,
  onSelectAppointment,
  onNewAppointment,
  onOpenDay,
}: {
  date: Date;
  origin: DOMRect;
  items: AgendaAppointment[];
  blocked: boolean;
  onClose: () => void;
  onSelectAppointment: (item: AgendaAppointment) => void;
  onNewAppointment: () => void;
  onOpenDay: () => void;
}) {
  const reduce = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [viewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const width = Math.min(440, viewport.width - 32);
  // Altura pelo conteúdo: cabeçalho + rodapé + ~60px por sessão, dentro da tela.
  const height = Math.min(540, viewport.height - 64, Math.max(280, 150 + Math.max(items.length, 1) * 60));
  const target = { left: (viewport.width - width) / 2, top: (viewport.height - height) / 2, width, height };
  const from = { left: origin.left, top: origin.top, width: origin.width, height: origin.height };
  const title = date.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const online = items.filter((item) => item.modality === "online").length;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <motion.div
        aria-hidden="true"
        className="fixed inset-0 z-[60] bg-black/30"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-card-title"
        className="fixed z-[61] flex flex-col overflow-hidden border border-border bg-card shadow-[0_40px_80px_-30px_rgba(0,0,0,0.45)]"
        initial={reduce ? { ...target, opacity: 0, borderRadius: 20 } : { ...from, borderRadius: 14 }}
        animate={{ ...target, opacity: 1, borderRadius: 20 }}
        exit={reduce ? { opacity: 0 } : { ...from, opacity: 0, borderRadius: 14 }}
        transition={{ duration: reduce ? 0.15 : 0.45, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <motion.div
          className="flex min-h-0 flex-1 flex-col"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { delay: reduce ? 0 : 0.2 } }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 pb-3 pt-[18px]">
            <div>
              <h3 id="day-card-title" className="text-[22px] font-medium tracking-[-0.03em]">
                {title.charAt(0).toUpperCase() + title.slice(1)}
              </h3>
              <p className="text-[13px] text-muted-foreground">
                {items.length
                  ? `${items.length} ${items.length === 1 ? "sessão" : "sessões"}${online ? ` · ${online} por vídeo` : ""}`
                  : blocked
                    ? "Horário bloqueado"
                    : "Dia livre"}
              </p>
            </div>
            <Button ref={closeRef} size="icon" variant="outline" aria-label="Fechar" data-hint="Fechar" data-hint-side="bottom" onClick={onClose}>
              <X className="size-4" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-2">
            {items.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                Nenhuma sessão neste dia. Marque uma nova ou bloqueie o horário.
              </p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectAppointment(item)}
                  className="grid w-full grid-cols-[48px_12px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl px-2 py-2.5 text-left transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <time className="font-mono text-xs text-muted-foreground">{time.format(new Date(item.start_time))}</time>
                  <i aria-hidden="true" className={cn("size-2.5 rounded-full", STATUS_COLOR[item.status])} />
                  <span className="min-w-0">
                    <b className="block truncate font-medium">{item.patient_name}</b>
                    <small className="flex items-center gap-1 text-xs text-muted-foreground">
                      {item.modality === "online" ? (
                        <Video aria-hidden="true" className="size-3" />
                      ) : (
                        <MapPin aria-hidden="true" className="size-3" />
                      )}
                      {[item.modality_display, item.duration_display, item.room_name].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                  <StatusBadge status={item.status} />
                </button>
              ))
            )}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
            <Button size="sm" variant="outline" onClick={onOpenDay}>
              Ver o dia
            </Button>
            <Button size="sm" className="ml-auto" leftIcon={<Plus className="size-4" />} onClick={onNewAppointment}>
              Nova consulta neste dia
            </Button>
          </div>
        </motion.div>
      </motion.div>
    </>
  );
}

/* ---------------------------------------------------------- semana e dia */

const HOUR_HEIGHT = 56;
const COMPACT_HOUR_HEIGHT = 40;

function NowLine({ start, hourHeight }: { start: number; hourHeight: number }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const offset = (now.getHours() + now.getMinutes() / 60 - start) * hourHeight;
  if (offset < 0) return null;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 z-[2] h-0.5 bg-brand before:absolute before:-left-1 before:-top-[3px] before:size-2 before:rounded-full before:bg-brand"
      style={{ top: offset }}
    />
  );
}

function TimeColumn({
  date,
  hours,
  appointments,
  blocks,
  onNewAppointment,
  onSelectAppointment,
  wide,
  hourHeight,
  gridMinutes = 60,
}: {
  hourHeight: number;
  gridMinutes?: number;
  date: Date;
  hours: number[];
  appointments: AgendaAppointment[];
  blocks: ScheduleBlock[];
  onNewAppointment: (date: Date, time: string) => void;
  onSelectAppointment: (appointment: AgendaAppointment) => void;
  wide?: boolean;
}) {
  const first = hours[0];
  const slots = hours.flatMap((hour) =>
    Array.from({ length: 60 / gridMinutes }, (_, index) => {
      const minute = index * gridMinutes;
      return { hour, minute, label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
    }),
  );
  const isToday = isSameDay(date, new Date());
  const items = appointments.filter((item) => isSameDay(item.start_time, date)).sort(byStart);
  const dayBlocks = blocks.filter((item) => isSameDay(item.start_time, date));
  const position = (value: string) => {
    const at = new Date(value);
    return (at.getHours() + at.getMinutes() / 60 - first) * hourHeight;
  };

  return (
    <div className={cn("relative border-l border-border", isToday && "bg-primary-soft/35")} style={{ height: hours.length * hourHeight }}>
      {slots.map(({ hour, minute, label }) => (
        <button
          key={label}
          // Pelo teclado, uma parada por hora; os intervalos ficam para o clique.
          tabIndex={minute === 0 ? 0 : -1}
          type="button"
          aria-label={`Marcar consulta em ${date.toLocaleDateString("pt-BR")} às ${label}`}
          onClick={() => onNewAppointment(date, label)}
          className={cn(
            "group absolute inset-x-0 border-t transition hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            minute === 0 ? "border-border/70" : "border-border/30",
          )}
          style={{ top: (hour - first + minute / 60) * hourHeight, height: (gridMinutes / 60) * hourHeight }}
        >
          <Plus aria-hidden="true" className="absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
        </button>
      ))}
      {dayBlocks.map((item) => {
        const top = Math.max(0, position(item.start_time));
        const bottom = Math.min(hours.length * hourHeight, position(item.end_time));
        if (bottom <= top) return null;
        return (
          <span
            key={`block-${item.id}`}
            className="pointer-events-none absolute inset-x-1 flex items-start gap-1 rounded-lg bg-[repeating-linear-gradient(45deg,hsl(var(--secondary))_0_6px,transparent_6px_12px)] px-2 py-1 text-xs text-muted-foreground"
            style={{ top, height: bottom - top }}
          >
            <LockKeyhole aria-hidden="true" className="mt-0.5 size-3" /> Bloqueado
          </span>
        );
      })}
      {items.map((item) => {
        const top = position(item.start_time);
        const height = Math.max(28, position(item.end_time) - top - 4);
        if (top + height < 0 || top > hours.length * hourHeight) return null;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectAppointment(item)}
            className={cn(
              "absolute inset-x-1 z-[1] overflow-hidden rounded-[10px] border border-l-[3px] border-border bg-card px-2 py-1.5 text-left text-xs shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              STATUS_BORDER[item.status],
            )}
            style={{ top: top + 2, height }}
          >
            {hourHeight < HOUR_HEIGHT && height < 44 ? (
              // Compacto: horário e nome na mesma linha para não cortar.
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {time.format(new Date(item.start_time))}
                </span>
                <b className="truncate font-medium">{item.patient_name}</b>
              </span>
            ) : (
              <>
                <b className="block truncate font-medium">{item.patient_name}</b>
                <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
                  {item.room_name ? (
                    <span
                      title={item.room_name}
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: item.room_color }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="truncate">
                    {time.format(new Date(item.start_time))}
                    {wide ? [item.duration_display, item.modality_display, item.room_name].filter(Boolean).map((text) => ` · ${text}`).join("") : ""}
                  </span>
                </span>
              </>
            )}
          </button>
        );
      })}
      {isToday && <NowLine start={first} hourHeight={hourHeight} />}
    </div>
  );
}

function HoursRail({ hours, hourHeight }: { hours: number[]; hourHeight: number }) {
  return (
    <div aria-hidden="true" style={{ height: hours.length * hourHeight }} className="relative">
      {hours.map((hour, index) => (
        <span
          key={hour}
          className="absolute right-2 -translate-y-1/2 font-mono text-xs text-muted-foreground"
          style={{ top: index * hourHeight }}
        >
          {index === 0 ? "" : `${String(hour).padStart(2, "0")}h`}
        </span>
      ))}
    </div>
  );
}

export function WeekView({
  currentDate,
  appointments,
  blocks,
  onNewAppointment,
  onSelectAppointment,
  display = DEFAULT_DISPLAY,
}: {
  display?: CalendarDisplay;
  currentDate: Date;
  appointments: AgendaAppointment[];
  blocks: ScheduleBlock[];
  onNewAppointment: (date: Date, time: string) => void;
  onSelectAppointment: (appointment: AgendaAppointment) => void;
}) {
  const start = startOfWeek(currentDate, display.weekStartsOn);
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const hours = visibleHours(display.startHour, display.endHour);
  const hourHeight = display.compact ? COMPACT_HOUR_HEIGHT : HOUR_HEIGHT;
  return (
    <div className="min-w-[820px] px-[18px] pb-[18px]">
      <div className="sticky top-0 z-[3] grid grid-cols-[56px_repeat(7,minmax(0,1fr))] bg-card">
        <span />
        {days.map((date) => {
          const today = isSameDay(date, new Date());
          return (
            <div key={date.toISOString()} className="py-2.5 text-center">
              <span className="block text-xs font-medium text-muted-foreground">{weekdays[date.getDay()]}</span>
              <b className={cn("text-lg font-medium tracking-[-0.02em]", today && "text-primary")}>{date.getDate()}</b>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
        <HoursRail hours={hours} hourHeight={hourHeight} />
        {days.map((date) => (
          <TimeColumn
            key={date.toISOString()}
            date={date}
            hours={hours}
            hourHeight={hourHeight}
            gridMinutes={display.gridMinutes}
            appointments={appointments}
            blocks={blocks}
            onNewAppointment={onNewAppointment}
            onSelectAppointment={onSelectAppointment}
          />
        ))}
      </div>
    </div>
  );
}

export function DayView({
  currentDate,
  appointments,
  blocks,
  onNewAppointment,
  onSelectAppointment,
  display = DEFAULT_DISPLAY,
}: {
  display?: CalendarDisplay;
  currentDate: Date;
  appointments: AgendaAppointment[];
  blocks: ScheduleBlock[];
  onNewAppointment: (date: Date, time: string) => void;
  onSelectAppointment: (appointment: AgendaAppointment) => void;
}) {
  const hours = visibleHours(display.startHour, display.endHour);
  const hourHeight = display.compact ? COMPACT_HOUR_HEIGHT : HOUR_HEIGHT;
  return (
    <div className="min-w-[520px] px-[18px] pb-[18px] pt-2">
      <div className="grid grid-cols-[56px_minmax(0,1fr)]">
        <HoursRail hours={hours} hourHeight={hourHeight} />
        <TimeColumn
          date={currentDate}
          hours={hours}
          hourHeight={hourHeight}
          gridMinutes={display.gridMinutes}
          appointments={appointments}
          blocks={blocks}
          onNewAppointment={onNewAppointment}
          onSelectAppointment={onSelectAppointment}
          wide
        />
      </div>
    </div>
  );
}
