"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Clock, Loader2, LockKeyhole, Pencil, Send, Smartphone } from "lucide-react";

import { cn } from "@/lib/utils";

import { FormQuestion } from "./form-question";
import {
  answerLabel,
  answerProblem,
  answeredCount,
  type Answers,
  buildSteps,
  draftKey,
  estimateMinutes,
  firstProblem,
  packDraft,
  payloadOf,
  resumeIndex,
  unpackDraft,
} from "./form-steps";
import { emptyAnswer, type PublicField } from "./public-form-rules";

export interface SubmitProblem {
  message: string;
  /** Pergunta a corrigir, quando o servidor aponta uma. */
  field?: number;
}

interface Props {
  form: { name: string; description?: string; fields: PublicField[] };
  clinicName?: string;
  /** Sem token não guarda nada no aparelho (é o caso da prévia do editor). */
  token?: string;
  expiresAt?: string;
  /** Dentro da moldura da prévia, em vez da tela inteira. */
  embedded?: boolean;
  /** Devolve o problema, ou nulo quando foi enviado. */
  onSubmit: (answers: Answers) => Promise<SubmitProblem | null>;
  /** A clínica mudou o formulário enquanto a pessoa respondia. */
  onOutdated?: () => Promise<void>;
}

const AUTO_ADVANCE_MS = 260;
const SAVE_EVERY_MS = 400;
const primary =
  "inline-flex min-h-13 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:opacity-60";
const quiet =
  "inline-flex min-h-13 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30";

type Screen = { kind: "intro" } | { kind: "question"; index: number; fromReview?: boolean } | { kind: "review" };

/** Rascunho só neste aparelho: o que não foi enviado não sai daqui. */
function useDeviceDraft(token: string | undefined, expiresAt: string | undefined, answers: Answers, enabled: boolean) {
  const keyRef = useRef<string | null>(null);
  const latest = useRef({ answers, enabled, expiresAt });
  useEffect(() => {
    latest.current = { answers, enabled, expiresAt };
  });

  const save = useCallback(() => {
    const { answers: current, enabled: on, expiresAt: end } = latest.current;
    if (!keyRef.current || !on) return;
    try {
      if (Object.keys(current).length) localStorage.setItem(keyRef.current, packDraft(current, end, Date.now()));
    } catch {
      // Aba privada ou sem espaço: a pessoa responde do mesmo jeito.
    }
  }, []);

  const load = useCallback(async () => {
    if (!token) return null;
    keyRef.current = await draftKey(token);
    try {
      return keyRef.current ? localStorage.getItem(keyRef.current) : null;
    } catch {
      return null;
    }
  }, [token]);

  const clear = useCallback(() => {
    try {
      if (keyRef.current) localStorage.removeItem(keyRef.current);
    } catch {
      // Nada guardado para apagar.
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(save, SAVE_EVERY_MS);
    return () => window.clearTimeout(timer);
  }, [answers, enabled, save]);

  // Fechar a aba ou trocar de aplicativo logo depois de digitar não perde a última letra.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, [save]);

  return { load, clear };
}

/** Formulário do paciente, uma pergunta por vez. Uma falha no envio não apaga o que ele escreveu. */
export function PublicForm({ form, clinicName, token, expiresAt, embedded, onSubmit, onOutdated }: Props) {
  const steps = useMemo(() => buildSteps(form.fields), [form.fields]);
  const [answers, setAnswers] = useState<Answers>({});
  const [screen, setScreen] = useState<Screen>({ kind: "intro" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [restored, setRestored] = useState(false);
  const { load, clear } = useDeviceDraft(token, expiresAt, answers, !sent);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const advanceTimer = useRef<number | undefined>(undefined);
  const ids = useId();

  useEffect(() => {
    let alive = true;
    void load().then((raw) => {
      const saved = alive ? unpackDraft(raw, steps, Date.now()) : null;
      if (!saved) return;
      setAnswers((current) => (Object.keys(current).length ? current : saved));
      setRestored(true);
    });
    return () => {
      alive = false;
    };
    // Só na abertura: se a clínica editar o formulário, o que está na tela vale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  const screenKey = screen.kind === "question" ? `q${screen.index}` : screen.kind;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    titleRef.current?.focus({ preventScroll: true });
    titleRef.current?.closest("[data-form-scroll]")?.scrollTo({ top: 0 });
    if (!embedded) window.scrollTo({ top: 0 });
  }, [screenKey, embedded]);

  function go(next: Screen) {
    window.clearTimeout(advanceTimer.current);
    setError("");
    setScreen(next);
  }

  const after = (index: number, fromReview?: boolean): Screen =>
    fromReview || index + 1 >= steps.length ? { kind: "review" } : { kind: "question", index: index + 1 };

  function advance() {
    if (screen.kind !== "question") return;
    const { field } = steps[screen.index];
    const problem = answerProblem(field, answers[String(field.id)]);
    if (problem) {
      setError(problem);
      titleRef.current?.scrollIntoView({ block: "center" });
    } else go(after(screen.index, screen.fromReview));
  }

  function change(field: PublicField, value: unknown) {
    setError("");
    setAnswers((current) => ({ ...current, [String(field.id)]: value }));
  }

  /** Toque numa opção: mostra a marca por um instante e segue. */
  function pick() {
    if (screen.kind !== "question") return;
    const { index, fromReview } = screen;
    window.clearTimeout(advanceTimer.current);
    advanceTimer.current = window.setTimeout(() => go(after(index, fromReview)), AUTO_ADVANCE_MS);
  }

  function restart() {
    clear();
    setAnswers({});
    setRestored(false);
    go({ kind: "intro" });
  }

  async function submit() {
    const missing = firstProblem(steps, answers);
    if (missing) {
      go({ kind: "question", index: missing.index, fromReview: true });
      setError(missing.message);
      return;
    }
    setError("");
    setSubmitting(true);
    const problem = await onSubmit(payloadOf(steps, answers));
    setSubmitting(false);
    if (!problem) {
      setSent(true);
      clear();
      return;
    }
    const index = steps.findIndex(({ field }) => field.id === problem.field);
    if (index >= 0) {
      go({ kind: "question", index, fromReview: true });
      setError(problem.message);
    } else if (problem.field !== undefined && onOutdated) {
      await onOutdated();
      setError("A clínica atualizou este formulário. Suas respostas continuam aqui: confira e envie de novo.");
    } else {
      setError(problem.message);
    }
  }

  const alert = error ? (
    <p id={`${ids}-error`} role="alert" className="mt-4 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
      {error}
    </p>
  ) : null;

  const done = answeredCount(steps, answers);
  const position = screen.kind === "intro" ? 0 : screen.kind === "review" ? steps.length : screen.index;
  const titleClass = "text-[clamp(1.35rem,5.2vw,1.75rem)] font-semibold leading-tight tracking-[-0.02em] outline-none [text-wrap:balance]";

  return (
    <div data-form-scroll={embedded ? "" : undefined} className={cn("flex flex-col bg-background", embedded ? "h-full overflow-y-auto" : "min-h-dvh")}>
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-4 px-5 py-3.5">
          <p className="min-w-0 truncate text-[13px] font-medium">{clinicName || "Elo Terapêutico"}</p>
          {screen.kind === "question" ? (
            <p className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
              {screen.index + 1} de {steps.length}
            </p>
          ) : null}
        </div>
        <div
          role="progressbar"
          aria-label="Progresso do formulário"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={position}
          className="h-1 bg-secondary"
        >
          <div
            className="h-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${steps.length ? (position / steps.length) * 100 : 0}%` }}
          />
        </div>
      </header>

      <form
        noValidate
        className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (screen.kind === "question") advance();
          else if (screen.kind === "review") void submit();
        }}
      >
        {screen.kind === "intro" ? (
          <div className="flex flex-1 flex-col justify-center py-10">
            <h1 ref={titleRef} tabIndex={-1} className={cn(titleClass, "text-[clamp(1.7rem,7vw,2.25rem)]")}>
              {form.name}
            </h1>
            {form.description ? <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{form.description}</p> : null}
            <ul className="mt-7 grid gap-3.5 text-sm text-muted-foreground">
              <li className="flex items-center gap-3">
                <Clock className="size-4.5 shrink-0 text-primary" aria-hidden="true" />
                {steps.length} {steps.length === 1 ? "pergunta" : "perguntas"}, cerca de {estimateMinutes(steps)} min
              </li>
              {token ? (
                <li className="flex items-center gap-3">
                  <Smartphone className="size-4.5 shrink-0 text-primary" aria-hidden="true" />
                  Pode parar e continuar depois neste aparelho
                </li>
              ) : null}
              <li className="flex items-center gap-3">
                <LockKeyhole className="size-4.5 shrink-0 text-primary" aria-hidden="true" />
                A clínica só vê as respostas depois que você enviar
              </li>
            </ul>
            <div className="mt-9 grid gap-2.5">
              <button
                type="button"
                className={primary}
                onClick={() => {
                  const index = restored ? resumeIndex(steps, answers) : 0;
                  go(index >= steps.length ? { kind: "review" } : { kind: "question", index });
                }}
              >
                {restored ? `Continuar (${done} de ${steps.length})` : "Começar"} <ArrowRight className="size-4.5" aria-hidden="true" />
              </button>
              {restored ? (
                <button type="button" className={quiet} onClick={restart}>
                  Apagar e começar de novo
                </button>
              ) : null}
            </div>
            <p className="mt-8 text-xs leading-relaxed text-muted-foreground">
              Este formulário não é atendimento de emergência. Se você está em sofrimento intenso, ligue 188 (CVV, 24 horas) ou 192 (SAMU).
            </p>
          </div>
        ) : null}

        {screen.kind === "question" ? (
          <>
            <div key={screen.index} className="flex-1 py-8 motion-safe:animate-fade-in">
              {steps[screen.index].section ? (
                <p className="mb-2.5 text-[13px] font-medium text-primary">{steps[screen.index].section}</p>
              ) : null}
              <h2 id={`${ids}-title`} ref={titleRef} tabIndex={-1} className={titleClass}>
                {steps[screen.index].field.label}
              </h2>
              <p id={`${ids}-help`} className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {[
                  steps[screen.index].opensSection ? steps[screen.index].sectionHelp : "",
                  steps[screen.index].field.help_text,
                  steps[screen.index].field.type === "checkbox" && !steps[screen.index].field.help_text ? "Marque quantas quiser." : "",
                  steps[screen.index].field.required ? "" : "Opcional.",
                ]
                  .filter(Boolean)
                  .join(" ")}
              </p>
              {/* Acima das opções: numa lista longa, embaixo ficaria fora da tela. */}
              {alert}
              <div className="mt-6">
                <FormQuestion
                  field={steps[screen.index].field}
                  value={answers[String(steps[screen.index].field.id)]}
                  onChange={(value) => change(steps[screen.index].field, value)}
                  onPick={pick}
                  labelledBy={`${ids}-title`}
                  describedBy={error ? `${ids}-help ${ids}-error` : `${ids}-help`}
                  invalid={Boolean(error)}
                />
              </div>
            </div>
            <footer className="sticky bottom-0 -mx-5 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
              <button
                type="button"
                className={quiet}
                onClick={() =>
                  go(screen.fromReview ? { kind: "review" } : screen.index === 0 ? { kind: "intro" } : { kind: "question", index: screen.index - 1 })
                }
              >
                <ArrowLeft className="size-4.5" aria-hidden="true" /> Voltar
              </button>
              <button type="submit" className={primary}>
                {screen.fromReview
                  ? "Pronto"
                  : !steps[screen.index].field.required && emptyAnswer(answers[String(steps[screen.index].field.id)])
                    ? "Pular"
                    : "Continuar"}
                <ArrowRight className="size-4.5" aria-hidden="true" />
              </button>
            </footer>
          </>
        ) : null}

        {screen.kind === "review" ? (
          <>
            <div className="flex-1 py-8">
              <h2 ref={titleRef} tabIndex={-1} className={titleClass}>
                Confira antes de enviar
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Você respondeu {done} de {steps.length}. Toque em uma resposta para mudar.
              </p>
              {alert}
              <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
                {steps.map(({ field }, index) => {
                  const value = answers[String(field.id)];
                  return (
                    <li key={field.id}>
                      <button
                        type="button"
                        onClick={() => go({ kind: "question", index, fromReview: true })}
                        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-primary/30"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] text-muted-foreground">{field.label}</span>
                          <span className={cn("mt-0.5 block whitespace-pre-line break-words text-[15px]", emptyAnswer(value) && "text-muted-foreground")}>
                            {answerLabel(field, value)}
                          </span>
                        </span>
                        <Pencil className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="sr-only">Mudar</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <footer className="sticky bottom-0 -mx-5 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
              <button type="button" className={quiet} onClick={() => go({ kind: "question", index: steps.length - 1 })}>
                <ArrowLeft className="size-4.5" aria-hidden="true" /> Voltar
              </button>
              <button type="submit" disabled={submitting} className={primary}>
                {submitting ? <Loader2 className="size-4.5 animate-spin" aria-hidden="true" /> : <Send className="size-4.5" aria-hidden="true" />}
                {submitting ? "Enviando…" : "Enviar respostas"}
              </button>
            </footer>
          </>
        ) : null}
      </form>
    </div>
  );
}
