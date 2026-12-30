"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

import { getAssistantBriefing } from "./api";
import { LiaWeekly } from "./lia-weekly";

const TONES = {
  danger: "bg-danger",
  warning: "bg-warning",
  info: "bg-info",
  success: "bg-success",
} as const;

/** Resumo do dia (e da semana) na abertura da Lia. Calculado no servidor, sem
 * IA: nada daqui vai para o serviço de IA, a menos que a pessoa clique em
 * "Pedir à Lia". */
export function LiaBriefing({ onAsk }: { onAsk: (prompt: string) => void }) {
  const [view, setView] = useState<"today" | "week">("today");
  const briefing = useQuery({
    queryKey: ["assistant", "briefing"],
    queryFn: getAssistantBriefing,
    staleTime: 60_000,
  });

  if (briefing.isLoading) {
    return (
      <div
        className="h-24 w-full animate-pulse rounded-2xl bg-secondary/70"
        aria-label="Carregando o resumo do dia"
      />
    );
  }
  if (briefing.isError || !briefing.data) return null;
  const { today, alerts, date } = briefing.data;
  const upcoming = today.filter((item) => !item.past);

  return (
    <section
      aria-label="Resumo"
      className="w-full rounded-[20px] border border-border bg-card p-3.5 text-left sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Período do resumo"
          className="flex items-center gap-1"
        >
          <CalendarDays
            className="mr-1 h-3.5 w-3.5 text-primary"
            aria-hidden="true"
          />
          {(
            [
              ["today", `Hoje · ${date}`],
              ["week", "Semana"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`lia-resumo-${key}`}
              aria-selected={view === key}
              aria-controls="lia-resumo-painel"
              onClick={() => setView(key)}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.14em] transition",
                view === key
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <Link
          href="/dashboard/agenda"
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Abrir agenda
        </Link>
      </div>

      <div
        id="lia-resumo-painel"
        role="tabpanel"
        aria-labelledby={`lia-resumo-${view}`}
      >
        {view === "week" ? (
          <LiaWeekly onAsk={onAsk} />
        ) : (
          <>
            <p className="mt-2 text-[14px]">
              {today.length === 0
                ? "Nenhuma sessão hoje."
                : upcoming.length === 0
                  ? `As ${today.length} sessões de hoje já passaram.`
                  : `${today.length} ${today.length === 1 ? "sessão" : "sessões"} hoje; a próxima é às ${upcoming[0].time}${upcoming[0].patient ? ` com ${upcoming[0].patient}` : ""}.`}
            </p>

            {upcoming.length > 1 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {upcoming.slice(1, 6).map((item) => (
                  <li
                    key={item.id}
                    className="rounded-full border border-border bg-card px-2.5 py-1 text-xs"
                  >
                    <span className="font-mono">{item.time}</span>{" "}
                    {item.patient}
                  </li>
                ))}
              </ul>
            )}

            {alerts.length > 0 && (
              <ul className="mt-3 grid gap-1.5 border-t border-foreground/[0.07] pt-3">
                {alerts.map((alert) => (
                  <li
                    key={alert.key}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        TONES[alert.tone],
                      )}
                    />
                    <span className="min-w-0 flex-1">{alert.title}</span>
                    <span className="flex items-center gap-2">
                      {alert.prompt && (
                        <button
                          type="button"
                          onClick={() => onAsk(alert.prompt as string)}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft/60 px-2.5 py-0.5 text-xs text-foreground transition hover:bg-primary-soft"
                        >
                          <Sparkles
                            className="h-3 w-3 text-primary"
                            aria-hidden="true"
                          />
                          Pedir à Lia
                        </button>
                      )}
                      <Link
                        href={alert.href}
                        aria-label={`Abrir: ${alert.title}`}
                        className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
