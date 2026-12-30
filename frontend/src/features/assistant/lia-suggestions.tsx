"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RotateCw } from "lucide-react";

import { cn } from "@/lib/utils";

import type { AssistantSuggestion } from "./api";
import { useSuggestions } from "./hooks/use-suggestions";
import { hiddenText, MAX_VISIBLE } from "./suggestions";

export const TONES: Record<AssistantSuggestion["tone"], string> = {
  danger: "bg-danger",
  warning: "bg-warning",
  info: "bg-info",
  success: "bg-success",
};

const primary =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

/** O que vale fazer hoje, com o motivo e a ação. */
export function LiaSuggestions({ onAsk }: { onAsk: (prompt: string) => void }) {
  const { briefing, pending, hidden: dismissed, restore, dismiss } = useSuggestions();
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? pending : pending.slice(0, MAX_VISIBLE);
  const hidden = pending.length - visible.length;

  return (
    <section aria-labelledby="lia-sugestoes" className="w-full">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="lia-sugestoes" className="text-[17px] font-semibold tracking-tight">
          Sugestões para hoje
        </h2>
        <p className="text-[13px] text-muted-foreground">Calculadas no Elo, sem usar IA</p>
      </div>

      {briefing.isLoading ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-3" role="status" aria-label="Carregando sugestões">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-36 animate-pulse rounded-[20px] bg-secondary" />
          ))}
        </div>
      ) : briefing.isError ? (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-danger">
          Não foi possível carregar as sugestões.
          <button type="button" onClick={() => void briefing.refetch()} className="inline-flex items-center gap-1 underline">
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> Tentar de novo
          </button>
        </p>
      ) : pending.length === 0 && dismissed > 0 ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[20px] border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          {hiddenText(dismissed)} Elas voltam amanhã se ainda valerem.
          <button
            type="button"
            onClick={restore}
            className="min-h-9 rounded-full font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Mostrar de novo
          </button>
        </p>
      ) : pending.length === 0 ? (
        <p className="mt-3 rounded-[20px] border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          Tudo em dia por aqui. Se algo mudar, eu aviso.
        </p>
      ) : (
        <ul className="mt-3 grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(250px,1fr))]">
          {visible.map((item) => (
            <li key={item.key} className="flex flex-col rounded-[20px] border border-border bg-card p-4">
              <div className="flex items-start gap-1">
                <p className="flex flex-1 items-baseline gap-2.5 text-[15px] font-medium leading-snug">
                  <span aria-hidden="true" className={cn("size-2 shrink-0 -translate-y-px rounded-full", TONES[item.tone])} />
                  {item.title}
                </p>
                {item.prompt && (
                  <Link
                    href={item.href}
                    aria-label={`Abrir a tela: ${item.title}`}
                    className="-mr-2 -mt-2 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{item.reason}</p>
              <div className="mt-auto flex flex-wrap items-center gap-1 pt-3.5">
                {item.prompt ? (
                  <button type="button" onClick={() => onAsk(item.prompt as string)} className={primary}>
                    {item.action}
                  </button>
                ) : (
                  <Link href={item.href} className={primary}>
                    {item.action}
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => dismiss(item.key)}
                  aria-label={`Hoje não: ${item.title}`}
                  className="min-h-9 rounded-full px-3 text-[13px] text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Hoje não
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {(hidden > 0 || (showAll && pending.length > MAX_VISIBLE)) && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((value) => !value)}
          className="mt-2 min-h-9 rounded-full px-2 text-[13px] font-medium text-primary hover:underline"
        >
          {showAll ? "Ver menos" : `Ver mais ${hidden}`}
        </button>
      )}
    </section>
  );
}
