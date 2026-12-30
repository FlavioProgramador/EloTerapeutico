"use client";

import { type FormEvent, useId, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

import { fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

export interface PortalTask {
  id: number;
  title: string;
  instructions: string;
  due_date: string | null;
  done: boolean;
  comment: string;
}

const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });

/** Uma tarefa combinada com o terapeuta: ler, marcar como feita e comentar. */
export function PortalTaskCard({
  task,
  onAnswer,
}: {
  task: PortalTask;
  /** Devolve a mensagem de erro, ou vazio se deu certo. */
  onAnswer: (answer: { id: number; done: boolean; comment: string }) => Promise<string>;
}) {
  const ids = useId();
  const [comment, setComment] = useState(task.comment);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function answer(done: boolean) {
    setBusy(true);
    setSaved(false);
    const problem = await onAnswer({ id: task.id, done, comment });
    setBusy(false);
    setError(problem);
    setSaved(!problem);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void answer(true);
  }

  return (
    <li className="rounded-xl bg-background/60 px-3.5 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-medium">{task.title}</h3>
        {task.done ? (
          <span className="inline-flex items-center gap-1 text-xs text-success">
            <CheckCircle2 className="size-3.5" aria-hidden="true" /> Feita
          </span>
        ) : task.due_date ? (
          <span className="text-xs text-muted-foreground">Até {shortDate.format(new Date(`${task.due_date}T12:00:00`))}</span>
        ) : null}
      </div>
      {task.instructions ? <p className="mt-1.5 whitespace-pre-line break-words text-sm text-muted-foreground">{task.instructions}</p> : null}
      <form onSubmit={submit} className="mt-3 grid gap-2">
        <label htmlFor={`${ids}-comment`} className="text-[13px] font-medium">
          Comentário <span className="font-normal text-muted-foreground">(opcional)</span>
        </label>
        <textarea
          id={`${ids}-comment`}
          value={comment}
          maxLength={2000}
          onChange={(event) => {
            setComment(event.target.value);
            setSaved(false);
          }}
          aria-describedby={`${ids}-hint`}
          className={cn("min-h-20", fieldTextareaClass)}
        />
        <p id={`${ids}-hint`} className="text-xs text-muted-foreground">
          Seu terapeuta lê antes da próxima sessão, não na hora. Em sofrimento intenso, ligue 188 (CVV) ou 192 (SAMU).
        </p>
        {error ? <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}
        {saved ? <p role="status" className="text-[13px] text-success">Salvo. Seu terapeuta vai ver.</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={busy || (task.done && comment.trim() === task.comment)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            {task.done ? "Salvar comentário" : "Marcar como feita"}
          </button>
          {task.done ? (
            <button type="button" disabled={busy} onClick={() => void answer(false)} className="text-[13px] font-medium text-primary hover:underline">
              Ainda não terminei
            </button>
          ) : null}
        </div>
      </form>
    </li>
  );
}
