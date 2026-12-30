"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/contexts/auth";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import {
  getAssistantConversation,
  getAssistantStatus,
  sendAssistantMessage,
  streamAssistantMessage,
  type AssistantAction,
  type AssistantTask,
} from "../api";
import { CONVERSATIONS_KEY } from "../lia-history";
import type { ChatEntry } from "../workspace/chat-rules";

/**
 * Estado da tela da Lia: tarefa, conversa, fontes e envio. A resposta chega em
 * pedaços quando o servidor transmite; sem isso, vem inteira.
 *
 * Com `screen`, é o mini chat de outra tela: não lê o endereço e avisa o servidor
 * só em qual tela a pessoa está.
 */
export function useLiaWorkspace({ screen }: { screen?: string } = {}) {
  const { user } = useAuth();
  const status = useQuery({
    queryKey: ["assistant", "status"],
    queryFn: getAssistantStatus,
    staleTime: 60_000,
  });
  // Atalhos de outras telas abrem a Lia já na tarefa certa (?tarefa=organizar).
  // As tarefas só aparecem depois da consulta de status, no cliente.
  const [taskKey, setTaskKey] = useState(() =>
    typeof window === "undefined" || screen
      ? "livre"
      : new URLSearchParams(window.location.search).get("tarefa") || "livre",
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
  const [liveSteps, setLiveSteps] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const abortRef = useRef<AbortController | null>(null);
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
      setMessages(detail.messages.map(({ role, content, id, actions }) => ({ role, content, id, actions })));
    } catch (err) {
      setError(getPublicErrorMessage(err, "Não foi possível abrir a conversa."));
    } finally {
      setLoadingConversation(false);
    }
  }

  // O mini chat abre a mesma conversa aqui (?conversa=<id>), uma vez só.
  const statusReady = status.isSuccess;
  const openFromLink = useEffectEvent((id: string) => {
    window.history.replaceState(null, "", window.location.pathname);
    void openConversation(id);
  });
  useEffect(() => {
    if (screen || !statusReady) return;
    const id = new URLSearchParams(window.location.search).get("conversa");
    if (!id) return;
    const timer = window.setTimeout(() => openFromLink(id));
    return () => window.clearTimeout(timer);
  }, [screen, statusReady]);

  // Acompanha o texto que chega, não a edição ou a confirmação dos cartões.
  const messageCount = messages.length;
  const lastContent = messages[messageCount - 1]?.content;
  useEffect(() => {
    const thread = threadRef.current;
    if (thread)
      thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
  }, [messageCount, lastContent, sending, liveSteps]);

  useEffect(() => () => abortRef.current?.abort(), []);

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
    abortRef.current?.abort();
    setMessages([]);
    setConversationId(null);
    setError(null);
    setNotice(null);
    setDraft("");
    inputRef.current?.focus();
  }

  function updateAction(messageIndex: number, next: AssistantAction) {
    setMessages((current) =>
      current.map((entry, index) =>
        index === messageIndex
          ? { ...entry, actions: entry.actions?.map((item) => (item.id === next.id ? next : item)) }
          : entry,
      ),
    );
  }

  async function send(override?: string, taskOverride?: string) {
    const text = (override ?? draft).trim();
    const activeTask = taskOverride ?? task?.key;
    if (!text || sending || !activeTask) return;
    const history: ChatEntry[] = [...messages, { role: "user", content: text }];
    setMessages(history);
    if (!override) setDraft("");
    setSending(true);
    setError(null);
    setLiveSteps([]);
    const started = performance.now();
    const payload = {
      task: activeTask,
      message: text,
      conversation_id: conversationId,
      sources: selectedSources,
      ...(screen ? { screen } : {}),
    };
    try {
      if (status.data?.streaming === false) {
        const result = await sendAssistantMessage(payload);
        setConversationId(result.conversation.id);
        setMessages([
          ...history,
          { role: "assistant", content: result.reply, seconds: (performance.now() - started) / 1000 },
        ]);
        setNotice(
          result.redactions > 0
            ? `Removi ${result.redactions} dado(s) pessoal(is) (CPF, telefone ou e-mail) antes de enviar.`
            : null,
        );
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      let partial = "";
      const showPartial = () =>
        setMessages([...history, { role: "assistant", content: partial, streaming: true }]);
      const result = await streamAssistantMessage(
        payload,
        (event) => {
          if (event.type === "delta") {
            partial += event.text;
            showPartial();
          } else if (event.type === "reset") {
            partial = "";
            setMessages(history);
          } else if (event.type === "status") {
            setLiveSteps((steps) => (steps.includes(event.text) ? steps : [...steps, event.text]));
          } else if (event.type === "names") {
            setNames((current) => ({ ...current, ...event.names }));
          }
        },
        controller.signal,
      );
      setConversationId(result.conversation.id);
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      setMessages([
        ...history,
        {
          role: "assistant",
          content: result.reply,
          id: result.message_id,
          actions: result.actions,
          seconds: (performance.now() - started) / 1000,
        },
      ]);
      setNotice(
        result.redactions > 0
          ? `Removi ${result.redactions} dado(s) pessoal(is) (CPF, telefone ou e-mail) antes de enviar.`
          : null,
      );
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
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
      setLiveSteps([]);
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    }
  }

  const ready = Boolean(status.data?.configured && status.data.allowed && task);

  return {
    status,
    ready,
    firstName,
    chatting,
    tasks,
    task,
    setTaskKey,
    chooseTask,
    applyShortcut,
    messages,
    names,
    updateAction,
    conversationId,
    openConversation,
    loadingConversation,
    restart,
    historyOpen,
    setHistoryOpen,
    draft,
    setDraft,
    send,
    sending,
    liveSteps,
    error,
    notice,
    menuOpen,
    setMenuOpen,
    availableSources,
    selectedSources,
    toggleSource,
    threadRef,
    inputRef,
    menuRef,
  };
}

export type LiaWorkspaceController = ReturnType<typeof useLiaWorkspace>;
