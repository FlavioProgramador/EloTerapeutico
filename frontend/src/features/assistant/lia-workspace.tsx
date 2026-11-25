"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUp,
  BookOpen,
  Check,
  ClipboardList,
  Copy,
  FileSignature,
  KeyRound,
  Lock,
  MessageCircle,
  MessagesSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

import {
  askAssistant,
  getAssistantStatus,
  type AssistantMessage,
  type AssistantTask,
} from "./api";

const TASK_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  mensagem: MessageCircle,
  organizar: ClipboardList,
  documento: FileSignature,
  psicoeducacao: BookOpen,
  livre: MessagesSquare,
};

/** Marca da Lia: um elo aberto, com o mesmo traço do logotipo. */
function LiaMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-primary-soft text-primary",
        className,
      )}
    >
      <Sparkles className="h-[55%] w-[55%]" />
    </span>
  );
}

export function LiaWorkspace() {
  const status = useQuery({
    queryKey: ["assistant", "status"],
    queryFn: getAssistantStatus,
    staleTime: 60_000,
  });
  // Atalhos de outras telas abrem a Lia já na tarefa certa (?tarefa=organizar).
  // As tarefas só aparecem depois da consulta de status, no cliente.
  const [taskKey, setTaskKey] = useState(() =>
    typeof window === "undefined"
      ? "mensagem"
      : new URLSearchParams(window.location.search).get("tarefa") || "mensagem",
  );
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const tasks = status.data?.tasks ?? [];
  const task = tasks.find((item) => item.key === taskKey) ?? tasks[0];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  function chooseTask(next: AssistantTask) {
    if (next.key === taskKey) return;
    setTaskKey(next.key);
    setMessages([]);
    setError(null);
    setNotice(null);
    inputRef.current?.focus();
  }

  function restart() {
    setMessages([]);
    setError(null);
    setNotice(null);
    setDraft("");
    inputRef.current?.focus();
  }

  async function send() {
    const text = draft.trim();
    if (!text || sending || !task) return;
    const history: AssistantMessage[] = [...messages, { role: "user", content: text }];
    setMessages(history);
    setDraft("");
    setSending(true);
    setError(null);
    try {
      const result = await askAssistant({ task: task.key, messages: history.slice(-12) });
      setMessages([...history, { role: "assistant", content: result.reply }]);
      setNotice(
        result.redactions > 0
          ? `Removi ${result.redactions} dado(s) pessoal(is) (CPF, telefone ou e-mail) antes de enviar.`
          : null,
      );
    } catch (err) {
      setMessages(messages);
      setDraft(text);
      setError(getPublicErrorMessage(err, "A Lia não conseguiu responder agora. Tente de novo."));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-[1200px] grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-3">
            <LiaMark className="size-10" />
            Lia
          </span>
        }
        description="Sua assistente de escrita: rascunhos de mensagens, documentos e anotações organizadas. Você revisa tudo antes de usar."
        actions={
          messages.length > 0 ? (
            <Button variant="outline" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={restart}>
              Nova conversa
            </Button>
          ) : undefined
        }
      />

      {status.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="h-72 animate-pulse rounded-2xl bg-secondary" />
          <div className="h-[460px] animate-pulse rounded-2xl bg-secondary" />
        </div>
      ) : status.isError || !status.data ? (
        <EmptyState
          title="Não foi possível abrir a Lia"
          description="Verifique a conexão e tente de novo."
          action={<Button onClick={() => status.refetch()}>Tentar de novo</Button>}
        />
      ) : !status.data.configured ? (
        <EmptyState
          icon={<KeyRound className="h-5 w-5" />}
          title="A Lia ainda não foi ativada"
          description="Ela precisa de uma chave de um serviço de IA (há opções gratuitas, como Groq e Google Gemini). Quem administra o sistema configura isso no servidor, sem custo de instalação."
        />
      ) : !status.data.allowed ? (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="A Lia faz parte dos planos com IA"
          description="Mude de plano para usar a assistente de escrita no seu consultório."
          action={
            <Link
              href="/planos"
              className="inline-flex h-10 items-center rounded-full bg-foreground px-5 text-sm font-medium text-background hover:opacity-90"
            >
              Ver planos
            </Link>
          }
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <nav aria-label="O que a Lia pode fazer" className="grid gap-2 max-lg:flex max-lg:overflow-x-auto max-lg:pb-1">
            <p className="px-1 text-xs font-medium uppercase tracking-wide text-muted-foreground max-lg:hidden">
              O que você precisa?
            </p>
            {tasks.map((item) => {
              const Icon = TASK_ICONS[item.key] ?? Sparkles;
              const active = item.key === task?.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => chooseTask(item)}
                  className={cn(
                    "flex items-start gap-3 rounded-2xl border p-3 text-left transition max-lg:min-w-[210px]",
                    active
                      ? "border-primary/40 bg-primary-soft/60"
                      : "border-border bg-card hover:bg-secondary",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-xl",
                      active ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">{item.title}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                      {item.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          <section
            aria-label="Conversa com a Lia"
            className="flex min-h-[520px] flex-col overflow-hidden rounded-2xl border border-border bg-card"
          >
            <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6" aria-live="polite">
              {messages.length === 0 && task && (
                <div className="mx-auto max-w-md py-10 text-center">
                  <LiaMark className="mx-auto size-12" />
                  <h2 className="mt-4 text-lg font-medium">{task.title}</h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">{task.description}</p>
                  <p className="mt-4 rounded-xl bg-secondary px-4 py-3 text-left text-[13px] text-muted-foreground">
                    {task.placeholder}
                  </p>
                </div>
              )}
              {messages.map((message, index) =>
                message.role === "user" ? (
                  <div key={index} className="flex justify-end">
                    <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-sm text-foreground">
                      {message.content}
                    </p>
                  </div>
                ) : (
                  <LiaReply key={index} content={message.content} />
                ),
              )}
              {sending && (
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <LiaMark className="size-8" />
                  <span className="inline-flex gap-1" aria-label="A Lia está escrevendo">
                    {[0, 1, 2].map((dot) => (
                      <span
                        key={dot}
                        className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-bounce"
                        style={{ animationDelay: `${dot * 120}ms` }}
                      />
                    ))}
                  </span>
                </div>
              )}
              <div ref={endRef} />
            </div>

            <div className="border-t border-border p-3 sm:p-4">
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
                className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:border-primary/50 focus-within:ring-4 focus-within:ring-primary/10"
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
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                  rows={2}
                  maxLength={6000}
                  placeholder={task?.placeholder ?? "Escreva aqui"}
                  className="max-h-48 min-h-[44px] flex-1 resize-y bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Enviar"
                  disabled={!draft.trim() || sending}
                  isLoading={sending}
                >
                  {!sending && <ArrowUp className="h-4 w-4" />}
                </Button>
              </form>
              <p className="mt-2 flex items-start gap-1.5 px-1 text-[12px] leading-snug text-muted-foreground">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                Não escreva o nome do paciente. CPF, telefone e e-mail são removidos antes do envio, e a conversa não fica salva.
                A Lia não faz diagnóstico nem indica tratamento.
              </p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function LiaReply({ content }: { content: string }) {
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
    <div className="flex items-start gap-3">
      <LiaMark className="size-8" />
      <div className="min-w-0 max-w-[92%] flex-1">
        <div className="rounded-2xl rounded-tl-md border border-border bg-background px-4 py-3">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-primary">
            Rascunho para revisar
          </p>
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{content}</div>
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
    </div>
  );
}
