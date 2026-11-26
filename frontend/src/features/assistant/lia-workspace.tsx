"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Database,
  FileSignature,
  History,
  KeyRound,
  Lock,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { LiaLogo } from "@/components/brand/lia-logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

import {
  getAssistantConversation,
  getAssistantStatus,
  sendAssistantMessage,
  type AssistantMessage,
  type AssistantTask,
} from "./api";
import { CONVERSATIONS_KEY, LiaHistory } from "./lia-history";

const MAX_CHARS = 6000;

const TASK_ICONS: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  mensagem: MessageCircle,
  organizar: ClipboardList,
  documento: FileSignature,
  psicoeducacao: BookOpen,
  livre: Sparkles,
};

/** Atalhos que preenchem a caixa de texto; o terapeuta completa antes de enviar. */
const TASK_SHORTCUTS: Record<string, string[]> = {
  mensagem: [
    "Lembrete de sessão com pedido de confirmação",
    "Remarcar o horário de quinta",
    "Boas-vindas ao novo paciente",
    "Lembrete para quem tem sessão amanhã",
  ],
  organizar: [
    "Organize em tópicos as anotações abaixo:",
    "Separe combinados e próximos passos:",
  ],
  documento: [
    "Declaração de comparecimento",
    "Contrato terapêutico com regras de falta",
    "Aviso de férias do consultório",
  ],
  psicoeducacao: [
    "Higiene do sono em tópicos curtos",
    "Respiração diafragmática passo a passo",
    "O que esperar da terapia",
  ],
  livre: [
    "Como está minha agenda nesta semana?",
    "Quem está com pagamento vencido?",
    "Resuma o financeiro deste mês",
    "Quem faz aniversário este mês?",
    "Quais formulários estão sem resposta?",
    "Como foi meu comparecimento nos últimos meses?",
    "Alguma mensagem falhou no envio?",
  ],
};

const REFINEMENTS = [
  { label: "Outra versão", prompt: "Escreva outra versão do último rascunho." },
  { label: "Mais curta", prompt: "Deixe o último rascunho mais curto." },
  { label: "Mais formal", prompt: "Deixe o último rascunho mais formal." },
  {
    label: "Mais acolhedora",
    prompt: "Deixe o último rascunho mais acolhedor.",
  },
];

function thinkingSteps(usingData: boolean) {
  return [
    "Lendo o pedido",
    "Removendo dados pessoais",
    ...(usingData ? ["Consultando os dados do consultório"] : []),
    "Escrevendo o rascunho",
  ];
}

interface ChatEntry extends AssistantMessage {
  seconds?: number;
}

function LiaOrb({ className, thinking = false }: { className?: string; thinking?: boolean }) {
  return <LiaLogo className={className} thinking={thinking} />;
}

function TaskIcon({
  taskKey,
  className,
}: {
  taskKey?: string;
  className?: string;
}) {
  const Icon = (taskKey && TASK_ICONS[taskKey]) || Sparkles;
  return <Icon className={className} />;
}

function AmbientGlow() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <span className="lia-glow left-[14%] top-[4%] h-[420px] w-[520px] bg-primary/25" />
      <span className="lia-glow right-[4%] top-[30%] h-[380px] w-[460px] bg-success/20 [animation-duration:24s]" />
      <span className="lia-glow bottom-[-10%] left-[36%] h-[320px] w-[380px] bg-info/10 [animation-duration:28s]" />
    </div>
  );
}

function formatSeconds(value: number) {
  return `${value.toFixed(1).replace(".", ",")}s`;
}

export function LiaWorkspace() {
  const { user } = useAuth();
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
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  // null = todas as fontes permitidas (padrão); a pessoa pode desligar cada uma.
  const [sourcesOverride, setSourcesOverride] = useState<string[] | null>(null);
  const queryClient = useQueryClient();
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const tasks = status.data?.tasks ?? [];
  const task = tasks.find((item) => item.key === taskKey) ?? tasks[0];
  const firstName = user?.full_name?.split(" ")[0];
  const chatting = messages.length > 0 || sending || loadingConversation;
  const availableSources = status.data?.sources ?? [];
  const selectedSources = sourcesOverride ?? availableSources.map((item) => item.key);

  function toggleSource(key: string) {
    setSourcesOverride((current) => {
      const base = current ?? availableSources.map((item) => item.key);
      return base.includes(key) ? base.filter((item) => item !== key) : [...base, key];
    });
  }

  async function openConversation(id: string) {
    setHistoryOpen(false);
    if (id === conversationId) return;
    setLoadingConversation(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await getAssistantConversation(id);
      setConversationId(detail.id);
      if (tasks.some((item) => item.key === detail.task)) setTaskKey(detail.task);
      setMessages(detail.messages.map(({ role, content }) => ({ role, content })));
    } catch (err) {
      setError(getPublicErrorMessage(err, "Não foi possível abrir a conversa."));
    } finally {
      setLoadingConversation(false);
    }
  }

  useEffect(() => {
    const thread = threadRef.current;
    if (thread)
      thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!menuOpen) return;
    function close(event: MouseEvent | KeyboardEvent) {
      if (
        event instanceof KeyboardEvent
          ? event.key === "Escape"
          : !menuRef.current?.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  function chooseTask(next: AssistantTask) {
    setMenuOpen(false);
    inputRef.current?.focus();
    if (next.key === taskKey) return;
    setTaskKey(next.key);
    setMessages([]);
    setConversationId(null);
    setError(null);
    setNotice(null);
  }

  function applyShortcut(text: string) {
    setDraft(text.endsWith(":") ? `${text}\n` : text);
    inputRef.current?.focus();
  }

  function restart() {
    setMessages([]);
    setConversationId(null);
    setError(null);
    setNotice(null);
    setDraft("");
    inputRef.current?.focus();
  }

  async function send(override?: string) {
    const text = (override ?? draft).trim();
    if (!text || sending || !task) return;
    const history: ChatEntry[] = [...messages, { role: "user", content: text }];
    setMessages(history);
    if (!override) setDraft("");
    setSending(true);
    setError(null);
    const started = performance.now();
    try {
      const result = await sendAssistantMessage({
        task: task.key,
        message: text,
        conversation_id: conversationId,
        sources: selectedSources,
      });
      setConversationId(result.conversation.id);
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      setMessages([
        ...history,
        {
          role: "assistant",
          content: result.reply,
          seconds: (performance.now() - started) / 1000,
        },
      ]);
      setNotice(
        result.redactions > 0
          ? `Removi ${result.redactions} dado(s) pessoal(is) (CPF, telefone ou e-mail) antes de enviar.`
          : null,
      );
    } catch (err) {
      setMessages(messages);
      if (!override) setDraft(text);
      setError(
        getPublicErrorMessage(
          err,
          "A Lia não conseguiu responder agora. Tente de novo.",
        ),
      );
    } finally {
      setSending(false);
    }
  }

  const ready = Boolean(status.data?.configured && status.data.allowed && task);

  return (
    <div className="relative -mx-4 -my-6 flex h-[calc(100%+3rem)] flex-col overflow-hidden md:-mx-7 md:-my-7 md:h-[calc(100%+3.5rem)]">
      <AmbientGlow />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.035] [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:3px_3px]"
      />

      {status.data?.configured && status.data.allowed && (
        <div className="relative z-10 flex justify-end gap-2 px-4 pt-4 md:px-7">
          {chatting && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={restart}
            >
              Nova conversa
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            aria-expanded={historyOpen}
            leftIcon={<History className="h-3.5 w-3.5" />}
            onClick={() => setHistoryOpen((value) => !value)}
          >
            Histórico
          </Button>
        </div>
      )}

      <LiaHistory
        open={historyOpen}
        activeId={conversationId}
        onClose={() => setHistoryOpen(false)}
        onOpenConversation={(id) => void openConversation(id)}
        onDeleted={(id) => {
          if (id === conversationId) restart();
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-[860px] flex-1 flex-col px-4 md:px-6">
        {status.isLoading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-5">
            <LiaOrb className="size-16" thinking />
            <div className="h-10 w-80 max-w-full animate-pulse rounded-2xl bg-secondary" />
            <div className="h-28 w-full animate-pulse rounded-[22px] bg-secondary" />
          </div>
        ) : status.isError || !status.data ? (
          <CenteredState
            title="Não foi possível abrir a Lia"
            description="Verifique a conexão e tente de novo."
            action={
              <Button onClick={() => status.refetch()}>Tentar de novo</Button>
            }
          />
        ) : !status.data.configured ? (
          <CenteredState
            icon={<KeyRound className="h-4 w-4" />}
            title="A Lia ainda não foi ativada"
            description="Ela precisa de uma chave de um serviço de IA (há opções gratuitas, como OpenRouter, Groq e Google Gemini). Quem administra o sistema configura isso no servidor."
          />
        ) : !status.data.allowed ? (
          <CenteredState
            icon={<Lock className="h-4 w-4" />}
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
          <>
            {!chatting ? (
              <section className="flex min-h-0 flex-1 flex-col overflow-y-auto py-6 text-center sm:py-8">
                {/* m-auto centraliza sem cortar o topo quando o conteúdo passa da altura. */}
                <div className="m-auto flex w-full flex-col items-center">
                  <LiaOrb className="size-14 sm:size-16" />
                  <p className="mt-6 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                    <span className="size-1.5 rounded-full bg-success shadow-[0_0_10px_hsl(var(--success))]" />
                    Lia · assistente de escrita
                  </p>
                  <h1 className="mt-2 text-[clamp(28px,4vw,44px)] font-medium leading-[1.05] tracking-[-0.035em] [text-wrap:balance]">
                    O que vamos escrever hoje
                    {firstName ? (
                      <>
                        ,{" "}
                        <span className="font-serif text-[1.08em] italic text-primary">
                          {firstName}?
                        </span>
                      </>
                    ) : (
                      "?"
                    )}
                  </h1>
                  <p className="mx-auto mt-3 max-w-[52ch] text-[14.5px] text-muted-foreground">
                    Mensagens, documentos e anotações organizadas. Tudo sai como
                    rascunho para você revisar antes de usar.
                  </p>

                  <div className="mt-7 grid w-full grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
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
                            "lia-glass rounded-2xl p-3 text-left transition duration-200 hover:-translate-y-0.5 hover:ring-1 hover:ring-primary/35",
                            active &&
                              "bg-primary-soft/70 ring-1 ring-primary/55",
                          )}
                        >
                          <span className="mb-2 grid size-7 place-items-center rounded-[9px] bg-secondary text-primary sm:mb-2.5">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="block text-[13px] font-medium leading-tight">
                            {item.title}
                          </span>
                          <span className="mt-1 hidden text-[11.5px] leading-snug text-muted-foreground sm:block">
                            {item.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {(TASK_SHORTCUTS[task?.key ?? ""] ?? []).map((shortcut) => (
                      <button
                        key={shortcut}
                        type="button"
                        onClick={() => applyShortcut(shortcut)}
                        className="rounded-full border border-dashed border-border px-3 py-1.5 text-[12.5px] text-muted-foreground transition hover:border-solid hover:border-primary/45 hover:text-foreground"
                      >
                        {shortcut}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            ) : (
              <div
                ref={threadRef}
                aria-live="polite"
                className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto py-6"
              >
                {messages.map((message, index) =>
                  message.role === "user" ? (
                    <p
                      key={index}
                      className="lia-rise max-w-[78%] self-end whitespace-pre-wrap rounded-[18px] rounded-br-md border border-border bg-secondary px-4 py-2.5 text-sm"
                    >
                      {message.content}
                    </p>
                  ) : (
                    <LiaDraft
                      key={index}
                      content={message.content}
                      taskTitle={task?.title ?? ""}
                      seconds={message.seconds}
                      disabled={sending}
                      showRefinements={index === messages.length - 1}
                      onRefine={(prompt) => void send(prompt)}
                    />
                  ),
                )}
                {sending && <ThinkingCard steps={thinkingSteps(selectedSources.length > 0)} />}
                {loadingConversation && (
                  <div className="grid gap-3">
                    <div className="h-10 w-2/3 animate-pulse self-end rounded-2xl bg-secondary" />
                    <div className="h-28 animate-pulse rounded-2xl bg-secondary" />
                  </div>
                )}
              </div>
            )}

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
                className="lia-glass rounded-[22px] px-3.5 pb-2.5 pt-3.5 shadow-[0_40px_80px_-30px_rgba(0,0,0,0.45)] transition focus-within:ring-1 focus-within:ring-primary/45"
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
                  className="max-h-52 min-h-14 w-full resize-none bg-transparent px-1.5 py-1 text-[15px] outline-none placeholder:text-muted-foreground focus-visible:shadow-none focus-visible:outline-none focus-visible:ring-0"
                />
                <div className="mt-1.5 flex items-center gap-2">
                  <div ref={menuRef} className="relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((open) => !open)}
                      className="inline-flex h-[34px] items-center gap-2 rounded-full border border-border bg-card px-3 text-[13px] transition hover:bg-secondary"
                    >
                      <TaskIcon
                        taskKey={task?.key}
                        className="h-4 w-4 text-primary"
                      />
                      <span className="max-w-[160px] truncate">
                        {task?.title}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                    {menuOpen && (
                      <div
                        role="menu"
                        className="lia-rise absolute bottom-11 left-0 z-20 w-[300px] max-w-[calc(100vw-3rem)] rounded-2xl border border-border bg-card p-1.5 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.45)]"
                      >
                        {tasks.map((item) => {
                          const Icon = TASK_ICONS[item.key] ?? Sparkles;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              role="menuitemradio"
                              aria-checked={item.key === task?.key}
                              onClick={() => chooseTask(item)}
                              className={cn(
                                "flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left hover:bg-secondary",
                                item.key === task?.key && "bg-secondary",
                              )}
                            >
                              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                              <span>
                                <span className="block text-[13px]">
                                  {item.title}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                  {item.description}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {availableSources.length > 0 && (
                    <div
                      role="group"
                      aria-label="Dados do consultório que a Lia pode consultar"
                      className="flex min-w-0 items-center gap-1 overflow-x-auto"
                    >
                      <Database className="ml-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      {availableSources.map((source) => {
                        const on = selectedSources.includes(source.key);
                        return (
                          <button
                            key={source.key}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleSource(source.key)}
                            title={on ? `A Lia vai consultar: ${source.label}` : `Deixar a Lia consultar: ${source.label}`}
                            className={cn(
                              "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs transition",
                              on
                                ? "border-primary/40 bg-primary-soft/70 text-foreground"
                                : "border-border text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {on && <Check className="h-3 w-3 text-primary" aria-hidden="true" />}
                            {source.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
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
          </>
        )}
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[5px] border border-b-2 border-border bg-card px-1 font-mono text-[10.5px]">
      {children}
    </kbd>
  );
}

function CenteredState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center py-10 text-center">
      <LiaOrb className="size-14 opacity-80" />
      <div className="lia-glass mt-6 max-w-md rounded-3xl px-6 py-5">
        <h1 className="flex items-center justify-center gap-2 text-lg font-medium">
          {icon && <span className="text-primary">{icon}</span>}
          {title}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
        {action && <div className="mt-4 flex justify-center">{action}</div>}
      </div>
    </section>
  );
}

function ThinkingCard({ steps }: { steps: string[] }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(
      () => setElapsed((performance.now() - started) / 1000),
      100,
    );
    return () => window.clearInterval(timer);
  }, []);

  // As duas primeiras etapas acontecem no servidor antes da chamada à IA.
  const visible = Math.min(
    steps.length,
    1 + Math.floor(elapsed / 0.6),
  );

  return (
    <div
      className="lia-rise flex items-start gap-3"
      aria-label="A Lia está escrevendo"
    >
      <LiaOrb className="size-[30px]" thinking />
      <div className="flex-1">
        <div className="flex justify-between text-[13px]">
          <span className="lia-shimmer">Lia está escrevendo…</span>
          <span className="font-mono text-xs text-muted-foreground">
            {formatSeconds(elapsed)}
          </span>
        </div>
        <ul className="mt-2.5 grid gap-1.5 text-[12.5px] text-muted-foreground">
          {steps.slice(0, visible).map((step, index) => {
            const done = index < steps.length - 1;
            return (
              <li key={step} className="lia-rise flex items-center gap-2">
                <span
                  className={cn("w-3.5 text-center", done && "text-success")}
                >
                  {done ? "✓" : "·"}
                </span>
                {step}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function LiaDraft({
  content,
  taskTitle,
  seconds,
  disabled,
  showRefinements,
  onRefine,
}: {
  content: string;
  taskTitle: string;
  seconds?: number;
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
      <LiaOrb className="size-[30px]" />
      <div className="lia-glass min-w-0 flex-1 rounded-[18px] rounded-tl-md px-4 py-3.5 shadow-[0_30px_60px_-34px_rgba(0,0,0,0.45)]">
        <p className="mb-2 flex justify-between gap-3 text-[10.5px] font-medium uppercase tracking-[0.14em] text-primary">
          <span>Rascunho para revisar</span>
          <span className="font-mono normal-case tracking-normal text-muted-foreground">
            {taskTitle}
            {seconds ? ` · ${formatSeconds(seconds)}` : ""}
          </span>
        </p>
        <div className="whitespace-pre-wrap text-sm leading-relaxed">
          {content}
        </div>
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
      </div>
    </div>
  );
}
