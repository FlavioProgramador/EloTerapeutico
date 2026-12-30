"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { formatSeconds } from "./chat-rules";
import { LiaAvatar } from "./lia-ui";

const REFINEMENTS = [
  { label: "Outra versão", prompt: "Escreva outra versão do último rascunho." },
  { label: "Mais curta", prompt: "Deixe o último rascunho mais curto." },
  { label: "Mais formal", prompt: "Deixe o último rascunho mais formal." },
  {
    label: "Mais acolhedora",
    prompt: "Deixe o último rascunho mais acolhedor.",
  },
];

/** Resposta da Lia, com copiar e pedidos de nova versão. */
export function LiaDraft({
  content,
  taskTitle,
  seconds,
  streaming = false,
  compact = false,
  proposal = false,
  disabled,
  showRefinements,
  onRefine,
}: {
  content: string;
  taskTitle: string;
  seconds?: number;
  streaming?: boolean;
  compact?: boolean;
  proposal?: boolean;
  disabled: boolean;
  showRefinements: boolean;
  onRefine: (prompt: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      toast.success("Rascunho copiado.");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto manualmente.");
    }
  }

  return (
    <div className="lia-rise flex items-start gap-3">
      {!compact && <LiaAvatar className="size-9" />}
      <div className="min-w-0 flex-1 rounded-[18px] rounded-tl-md border border-border bg-card px-4 py-3.5">
        <p className="mb-2 flex justify-between gap-3 text-[10.5px] font-medium uppercase tracking-[0.14em] text-primary">
          <span>{streaming ? "Lia está escrevendo" : proposal ? "Proposta da Lia" : "Rascunho para revisar"}</span>
          <span className="font-mono normal-case tracking-normal text-muted-foreground">
            {compact ? "" : taskTitle}
            {seconds ? `${compact ? "" : " · "}${formatSeconds(seconds)}` : ""}
          </span>
        </p>
        <div className="whitespace-pre-wrap text-sm leading-relaxed">
          {content}
          {streaming && (
            <span aria-hidden="true" className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-primary/70 align-[-2px]" />
          )}
        </div>
        {!streaming && (
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-foreground/[0.07] pt-3">
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-foreground transition hover:bg-secondary"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? "Copiado" : "Copiar"}
          </button>
          {showRefinements &&
            REFINEMENTS.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={disabled}
                onClick={() => onRefine(item.prompt)}
                className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground transition hover:text-foreground disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
        </div>
        )}
      </div>
    </div>
  );
}
