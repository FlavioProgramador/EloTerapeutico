"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays } from "lucide-react";

import { cn } from "@/lib/utils";

import { useSuggestions } from "./hooks/use-suggestions";
import { LiaWeekly } from "./lia-weekly";
import { sessionsText } from "./suggestions";

/** Resumo do dia (e da semana) na abertura da Lia. Calculado no servidor, sem
 * IA: nada daqui vai para o serviço de IA, a menos que a pessoa clique em
 * "Pedir análise à Lia". */
export function LiaBriefing({ onAsk }: { onAsk: (prompt: string) => void }) {
  const [view, setView] = useState<"today" | "week">("today");
  const { briefing } = useSuggestions();

  if (briefing.isLoading) {
    return (
      <div
        className="h-24 w-full animate-pulse rounded-2xl bg-secondary/70"
        aria-label="Carregando o resumo do dia"
      />
    );
  }
  if (briefing.isError || !briefing.data) return null;
  const { today, date } = briefing.data;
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
              {sessionsText(briefing.data)}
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
          </>
        )}
      </div>
    </section>
  );
}
