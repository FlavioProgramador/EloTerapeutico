"use client";

import Link from "next/link";
import { X } from "lucide-react";

import type { AssistantSuggestion } from "../api";

const action =
  "inline-flex min-h-8 items-center rounded-full text-[13px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Balão ao lado do mascote com a sugestão mais urgente desta tela. */
export function LiaTip({
  tip,
  onAsk,
  onClose,
}: {
  tip: AssistantSuggestion;
  onAsk: (prompt: string) => void;
  onClose: () => void;
}) {
  return (
    <aside
      aria-label="Sugestão da Lia"
      className="lia-rise absolute bottom-9 right-[5.75rem] z-30 flex w-[min(270px,calc(100%-7rem))] items-start gap-1 rounded-[18px] rounded-br-md border border-border bg-card py-2.5 pl-3.5 pr-1.5 shadow-[0_16px_34px_-18px_rgba(0,0,0,0.6)] print:hidden md:right-[6.25rem]"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-snug">{tip.title}</p>
        {tip.prompt ? (
          <button type="button" className={action} onClick={() => onAsk(tip.prompt as string)}>
            {tip.action}
          </button>
        ) : (
          <Link href={tip.href} className={action} onClick={onClose}>
            {tip.action}
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Fechar sugestão"
        className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
