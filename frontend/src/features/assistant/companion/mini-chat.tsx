"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUp, Maximize2, RotateCcw, ShieldCheck, X } from "lucide-react";

import { LiaMascot, type LiaMood } from "@/components/brand/lia-mascot";
import { cn } from "@/lib/utils";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { MAX_MESSAGE_CHARS } from "../workspace/chat-rules";
import { SourcesButton, SourceToggles } from "../workspace/composer-controls";
import { ThreadSection } from "../workspace/thread-section";
import type { AssistantSuggestion } from "../api";
import { TONES } from "../lia-suggestions";
import { trapTab } from "./focus-trap";
import { promptsFor, type LiaScreen } from "./screens";

const iconButton =
  "grid size-10 place-items-center rounded-full text-foreground/70 transition hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Conversa pequena. Usa o mesmo controlador da tela da Lia: envio, propostas e avisos são os mesmos. */
export function MiniChat({
  ws,
  screen,
  suggestions,
  mood,
  modal,
  onClose,
}: {
  ws: LiaWorkspaceController;
  screen: LiaScreen;
  /** Sugestões do dia desta tela que a Lia pode continuar. */
  suggestions: AssistantSuggestion[];
  mood: LiaMood;
  /** Cobre a tela (celular): o foco não pode ir para o que está atrás. */
  modal: boolean;
  onClose: () => void;
}) {
  const { chatting, conversationId, draft, setDraft, send, sending, ready, error, notice, inputRef, restart } = ws;
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const prompts = promptsFor(screen, ws.selectedSources);

  function choose(text: string) {
    if (text.endsWith(" ")) {
      setDraft(text);
      inputRef.current?.focus();
    } else {
      void send(text);
    }
  }

  return (
    <section
      id="lia-mini-chat"
      role="dialog"
      aria-label="Conversa com a Lia"
      aria-modal={modal || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        } else if (modal) {
          trapTab(event);
        }
      }}
      className="lia-rise absolute z-40 flex flex-col overflow-hidden border-border bg-card shadow-[0_30px_70px_-28px_rgba(0,0,0,0.6)] max-sm:inset-0 sm:bottom-24 sm:right-6 sm:h-[min(600px,calc(100%-7.5rem))] sm:w-[400px] sm:rounded-[26px] sm:border print:hidden"
    >
      <header className="flex items-center gap-2.5 bg-[hsl(var(--lia-wall))] py-2.5 pl-3.5 pr-2">
        <LiaMascot mood={mood} className="size-11" />
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="text-[15px] font-semibold">Lia</h2>
          <p className="truncate text-[13px] text-foreground/75">Você está em {screen.label}</p>
        </div>
        {chatting && (
          <button type="button" className={iconButton} aria-label="Nova conversa" title="Nova conversa" onClick={restart}>
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
        {sending ? (
          // Sair agora interromperia a resposta, que ainda não está no histórico.
          <button
            type="button"
            disabled
            className={cn(iconButton, "cursor-not-allowed opacity-40")}
            aria-label="Abrir na tela da Lia (espere a resposta terminar)"
            title="Espere a resposta terminar"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        ) : (
          <Link
            href={conversationId ? `/dashboard/lia?conversa=${conversationId}` : "/dashboard/lia"}
            className={iconButton}
            aria-label="Abrir na tela da Lia"
            title="Abrir na tela da Lia"
          >
            <Maximize2 className="h-4 w-4" />
          </Link>
        )}
        <button type="button" className={iconButton} aria-label="Fechar" title="Fechar" onClick={onClose}>
          <X className="h-[18px] w-[18px]" />
        </button>
      </header>

      {chatting ? (
        <ThreadSection ws={ws} compact />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-4">
          <p className="mb-1 max-w-[90%] rounded-[18px] rounded-bl-md bg-secondary px-4 py-2.5 text-sm">
            {screen.hello ?? "Oi! Posso ajudar com algo desta tela?"}
          </p>
          {suggestions.map((item) => (
            <button
              key={item.key}
              type="button"
              disabled={!ready || sending}
              onClick={() => void send(item.prompt as string)}
              className="flex min-h-11 items-baseline gap-2.5 rounded-2xl border border-primary/40 bg-primary-soft/50 px-3.5 py-2.5 text-left text-sm transition hover:border-primary/70 hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <span aria-hidden="true" className={cn("size-2 shrink-0 -translate-y-px rounded-full", TONES[item.tone])} />
              <span>
                <span className="block font-medium">{item.action}</span>
                <span className="block text-[13px] text-muted-foreground">{item.title}</span>
              </span>
            </button>
          ))}
          {prompts.map((prompt) => (
            <button
              key={prompt.text}
              type="button"
              disabled={!ready || sending}
              onClick={() => choose(prompt.text)}
              className="min-h-11 rounded-2xl border border-border px-3.5 py-2.5 text-left text-sm transition hover:border-primary/60 hover:bg-primary-soft/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {prompt.text.trimEnd()}
              {prompt.text.endsWith(" ") && "…"}
            </button>
          ))}
        </div>
      )}

      <div className="px-3 pb-3">
        {error && (
          <p role="alert" className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mb-2 flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2 text-[13px] text-success">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" /> {notice}
          </p>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="flex items-end gap-1.5 rounded-[22px] border border-border bg-background py-1 pl-3.5 pr-1 transition focus-within:border-primary/60"
        >
          <label htmlFor="lia-mini-input" className="sr-only">
            Mensagem para a Lia
          </label>
          <textarea
            id="lia-mini-input"
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={MAX_MESSAGE_CHARS}
            placeholder="Escreva para a Lia"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
            className="max-h-32 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-[15px] !outline-none [field-sizing:content] placeholder:text-muted-foreground max-sm:text-base"
          />
          <button
            type="submit"
            aria-label="Enviar"
            disabled={!draft.trim() || sending || !ready}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </form>
        {ws.availableSources.length > 0 && (
          <div className="mt-2">
            <SourcesButton ws={ws} open={sourcesOpen} onToggle={() => setSourcesOpen((value) => !value)} />
            {sourcesOpen && <SourceToggles ws={ws} />}
          </div>
        )}
        <p className="mt-2 px-1.5 text-xs leading-snug text-muted-foreground">
          Nada é feito sem a sua confirmação. Nomes de pacientes, CPF, telefone e e-mail não vão para o serviço de IA.
        </p>
      </div>
    </section>
  );
}
