"use client";

import { ArrowUp, Lock, ShieldCheck } from "lucide-react";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { SourceToggles, TaskMenu } from "./composer-controls";
import { Kbd } from "./lia-ui";

const MAX_CHARS = 6000;

/** Caixa de mensagem, com avisos, tarefa, fontes e envio. */
export function Composer({ ws }: { ws: LiaWorkspaceController }) {
  const { error, notice, inputRef, draft, setDraft, send, task, availableSources, sending, ready } = ws;

  return (
    <div className="relative pb-5 pt-2">
      {error && (
        <p
          role="alert"
          className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mb-2 flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2 text-[13px] text-success"
        >
          <ShieldCheck
            className="h-4 w-4 shrink-0"
            aria-hidden="true"
          />{" "}
          {notice}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        className="lia-glass rounded-[22px] px-3.5 pb-2.5 pt-3.5 shadow-[0_40px_80px_-30px_rgba(0,0,0,0.45)] transition"
      >
        <label htmlFor="lia-input" className="sr-only">
          Mensagem para a Lia
        </label>
        <textarea
          id="lia-input"
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              void send();
            }
          }}
          rows={2}
          maxLength={MAX_CHARS}
          placeholder={task?.placeholder ?? "Escreva aqui"}
          className="max-h-52 min-h-14 w-full resize-none bg-transparent px-1.5 py-1 text-[15px] !outline-none placeholder:text-muted-foreground focus-visible:!outline-none focus-visible:shadow-none focus-visible:ring-0"
        />
        <div className="mt-1.5 flex items-center gap-2">
          <TaskMenu ws={ws} />
          {availableSources.length > 0 && <SourceToggles ws={ws} />}
          <span className="flex-1" />
          <span className="font-mono text-[11px] text-muted-foreground">
            {draft.length}/{MAX_CHARS}
          </span>
          <button
            type="submit"
            aria-label="Enviar"
            disabled={!draft.trim() || sending || !ready}
            className="grid size-[38px] place-items-center rounded-full bg-foreground text-background transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:translate-y-0"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </form>
      <div className="mx-1.5 mt-2.5 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>
          <Kbd>Enter</Kbd> envia · <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd>{" "}
          nova linha
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Lock className="h-3 w-3 text-success" aria-hidden="true" />
          Nomes de pacientes, CPF, telefone e e-mail não vão para o serviço de IA · histórico
          criptografado · a Lia não faz diagnóstico
        </span>
      </div>
    </div>
  );
}
