"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { CalendarPlus, MapPin, Video } from "lucide-react";
import { Fragment, useEffect, useId, useState } from "react";

import type { AgendaAppointment as Appointment } from "@/features/agenda/types";
import { cn } from "@/lib/utils";

import { Card, CardHeader, Pill, type Tone } from "./primitives";

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

const STATUS: Record<string, { label: string; tone: Tone }> = {
  completed: { label: "Realizada", tone: "good" },
  missed: { label: "Faltou", tone: "bad" },
  cancelled: { label: "Cancelada", tone: "neutral" },
  confirmed: { label: "Confirmada", tone: "brand" },
  scheduled: { label: "Sem confirmação", tone: "warn" },
  rescheduled: { label: "Remarcada", tone: "neutral" },
};

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function untilLabel(minutes: number) {
  if (minutes <= 0) return "agora";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
}

export function TodayPanel({
  items,
  canOpenRecords,
}: {
  items: Appointment[];
  canOpenRecords: boolean;
}) {
  const titleId = useId();
  const reduce = useReducedMotion();
  const now = useNow();
  const sorted = [...items]
    .filter((item) => item.status !== "rescheduled")
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const next = sorted.find(
    (item) => !["cancelled", "completed", "missed"].includes(item.status) && new Date(item.end_time) >= now,
  );
  const online = sorted.filter((item) => item.modality === "online").length;
  const nowIndex = sorted.findIndex((item) => new Date(item.start_time) > now);
  const minutesToNext = next ? Math.round((new Date(next.start_time).getTime() - now.getTime()) / 60_000) : 0;

  return (
    <Card aria-labelledby={titleId} className="flex flex-col pb-2">
      <CardHeader
        titleId={titleId}
        title="Hoje"
        description={
          sorted.length
            ? `${sorted.length} ${sorted.length === 1 ? "sessão" : "sessões"}${online ? ` · ${online} por vídeo` : ""}`
            : "Agenda livre"
        }
        action={
          <Link href="/dashboard/agenda" className="text-[13px] font-medium text-primary hover:underline">
            Abrir agenda
          </Link>
        }
      />

      {next && (
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="mx-3.5 mb-1.5 mt-3.5 grid gap-3 rounded-[14px] bg-foreground p-4 text-background"
        >
          <div className="flex items-center justify-between gap-3 text-xs opacity-75">
            <span className="inline-flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-60 motion-reduce:animate-none" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-brand" />
              </span>
              {minutesToNext > 0 ? (
                <>
                  Próxima sessão em <b className="font-mono font-medium">{untilLabel(minutesToNext)}</b>
                </>
              ) : (
                "Sessão em andamento"
              )}
            </span>
            <span className="font-mono">
              {timeFormat.format(new Date(next.start_time))} – {timeFormat.format(new Date(next.end_time))}
            </span>
          </div>
          <div>
            <h3 className="truncate text-[22px] font-medium tracking-[-0.03em]">{next.patient_name || "Paciente"}</h3>
            <p className="text-[13px] opacity-70">
              {[next.type_display, next.modality_display, next.room_name].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canOpenRecords && (
              <Link
                href={`/dashboard/records/${next.patient}`}
                className="inline-flex h-[34px] items-center rounded-full bg-background px-3 text-[13px] font-medium text-foreground transition hover:opacity-90"
              >
                Abrir prontuário
              </Link>
            )}
            <Link
              href={`/dashboard/agenda?appointment=${next.id}`}
              className="inline-flex h-[34px] items-center rounded-full border border-background/25 px-3 text-[13px] font-medium transition hover:bg-background/10"
            >
              Ver na agenda
            </Link>
          </div>
        </motion.div>
      )}

      {sorted.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center">
          <CalendarPlus aria-hidden="true" className="h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Nenhuma sessão marcada para hoje.</p>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            Aproveite para revisar evoluções ou organizar a semana.
          </p>
          <Link
            href="/dashboard/agenda?nova=1"
            className="mt-5 inline-flex h-9 items-center rounded-full bg-foreground px-4 text-sm font-medium text-background hover:opacity-90"
          >
            Marcar sessão
          </Link>
        </div>
      ) : (
        <ol className="relative px-3.5 pb-1 pt-1.5 before:absolute before:bottom-6 before:left-[calc(14px+6px+46px+10px+6px)] before:top-6 before:w-px before:bg-border">
          {sorted.map((item, index) => {
            const status = STATUS[item.status] ?? { label: item.status_display, tone: "neutral" as Tone };
            const isNext = next?.id === item.id;
            const dot = isNext
              ? "border-brand bg-brand shadow-[0_0_0_4px_hsl(var(--brand)/0.22)]"
              : item.status === "completed"
                ? "border-success bg-success"
                : item.status === "missed"
                  ? "border-danger bg-danger"
                  : "border-border-strong bg-card";
            return (
              <Fragment key={item.id}>
                {index === nowIndex && (
                  <li aria-label={`Agora, ${timeFormat.format(now)}`} className="grid h-3.5 grid-cols-[46px_14px_1fr] items-center gap-2.5 px-1.5">
                    <span className="font-mono text-xs text-primary">{timeFormat.format(now)}</span>
                    <i className="relative col-span-2 h-px bg-brand before:absolute before:-top-[3px] before:left-0.5 before:h-[7px] before:w-[7px] before:rounded-full before:bg-brand" />
                  </li>
                )}
                <li>
                  <Link
                    href={`/dashboard/agenda?appointment=${item.id}`}
                    className="grid grid-cols-[46px_14px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[10px] px-1.5 py-2 transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <time className="font-mono text-xs text-muted-foreground" dateTime={item.start_time}>
                      {timeFormat.format(new Date(item.start_time))}
                    </time>
                    <span aria-hidden="true" className={cn("relative z-[1] h-2.5 w-2.5 justify-self-center rounded-full border-2", dot)} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{item.patient_name || "Paciente"}</span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        {item.modality === "online" ? (
                          <Video aria-hidden="true" className="h-3 w-3" />
                        ) : (
                          <MapPin aria-hidden="true" className="h-3 w-3" />
                        )}
                        <span className="truncate">{[item.type_display, item.modality_display].filter(Boolean).join(" · ")}</span>
                      </span>
                    </span>
                    <Pill tone={status.tone}>{status.label}</Pill>
                  </Link>
                </li>
              </Fragment>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
