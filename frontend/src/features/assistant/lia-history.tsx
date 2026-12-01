"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Lock, Pencil, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

import {
  deleteAssistantConversation,
  listAssistantConversations,
  renameAssistantConversation,
  type AssistantConversationSummary,
} from "./api";

export const CONVERSATIONS_KEY = ["assistant", "conversations"] as const;

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });

function groupLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000);
  if (diffDays <= 0) return "Hoje";
  if (diffDays === 1) return "Ontem";
  if (diffDays < 7) return "Últimos 7 dias";
  if (diffDays < 30) return "Últimos 30 dias";
  return "Mais antigas";
}

function whenLabel(iso: string) {
  const date = new Date(iso);
  return groupLabel(iso) === "Hoje" ? timeFormat.format(date) : dateFormat.format(date).replace(".", "");
}

export function LiaHistory({
  open,
  activeId,
  onClose,
  onOpenConversation,
  onDeleted,
}: {
  open: boolean;
  activeId: string | null;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
  onDeleted: (id: string) => void;
}) {
  const confirm = useConfirm();
  const prompt = usePrompt();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim());
  const searchRef = useRef<HTMLInputElement>(null);

  const conversations = useQuery({
    queryKey: [...CONVERSATIONS_KEY, query],
    queryFn: () => listAssistantConversations(query),
    enabled: open,
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const remove = useMutation({
    mutationFn: deleteAssistantConversation,
    onSuccess: async (_, id) => {
      await queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      onDeleted(id);
      toast.success("Conversa apagada.");
    },
    onError: () => toast.error("Não foi possível apagar a conversa."),
  });
  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => renameAssistantConversation(id, title),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY }),
    onError: () => toast.error("Não foi possível renomear a conversa."),
  });

  async function askDelete(item: AssistantConversationSummary) {
    const ok = await confirm({
      title: "Apagar esta conversa?",
      description: `"${item.title}" sai do seu histórico de vez.`,
      confirmLabel: "Apagar",
      tone: "danger",
    });
    if (ok) remove.mutate(item.id);
  }

  async function askRename(item: AssistantConversationSummary) {
    const title = await prompt({
      title: "Renomear conversa",
      label: "Nome",
      defaultValue: item.title,
      confirmLabel: "Salvar",
    });
    if (title && title.trim() && title.trim() !== item.title) rename.mutate({ id: item.id, title: title.trim() });
  }

  const items = conversations.data ?? [];
  const groups: Array<[string, AssistantConversationSummary[]]> = [];
  for (const item of items) {
    const label = groupLabel(item.updated_at);
    const group = groups.find(([name]) => name === label);
    if (group) group[1].push(item);
    else groups.push([label, [item]]);
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={cn(
          "absolute inset-0 z-20 bg-background/40 backdrop-blur-[2px] transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        aria-label="Histórico de conversas"
        aria-hidden={!open}
        inert={!open}
        className={cn(
          "absolute inset-y-0 right-0 z-30 flex bg-card w-[min(360px,100%)] flex-col border-l border-border shadow-[0_0_60px_-20px_rgba(0,0,0,0.5)] transition-transform duration-300",
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <History className="h-4 w-4 text-primary" aria-hidden="true" /> Histórico
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar histórico"
            className="grid size-8 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <label className="relative mx-4 mb-2 block">
          <span className="sr-only">Buscar nas conversas</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar nas conversas"
            className="h-9 w-full rounded-full border border-border bg-background pl-9 pr-3 text-[13px] outline-none transition focus:border-primary/45 focus:ring-4 focus:ring-primary/10"
          />
        </label>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {conversations.isLoading ? (
            <div className="grid gap-2 px-2 pt-2">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="h-14 animate-pulse rounded-xl bg-secondary" />
              ))}
            </div>
          ) : conversations.isError ? (
            <p className="px-3 pt-4 text-[13px] text-danger">
              Não foi possível carregar o histórico.{" "}
              <button type="button" className="underline" onClick={() => conversations.refetch()}>
                Tentar de novo
              </button>
            </p>
          ) : items.length === 0 ? (
            <p className="px-3 pt-6 text-center text-[13px] text-muted-foreground">
              {query ? `Nada encontrado para "${query}".` : "Suas conversas com a Lia aparecem aqui."}
            </p>
          ) : (
            groups.map(([label, group]) => (
              <section key={label} className="mt-2">
                <h3 className="px-3 pb-1 text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">{label}</h3>
                <ul className="grid gap-0.5">
                  {group.map((item) => (
                    <li key={item.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => onOpenConversation(item.id)}
                        aria-current={item.id === activeId ? "true" : undefined}
                        className={cn(
                          "w-full rounded-xl px-3 py-2 pr-16 text-left transition hover:bg-secondary",
                          item.id === activeId && "bg-primary-soft/70 ring-1 ring-primary/35",
                        )}
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[13px] font-medium">{item.title}</span>
                          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground group-hover:invisible">
                            {whenLabel(item.updated_at)}
                          </span>
                        </span>
                        {item.preview && (
                          <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground">{item.preview}</span>
                        )}
                      </button>
                      <span className="absolute right-2 top-1.5 hidden gap-0.5 group-focus-within:flex group-hover:flex">
                        <button
                          type="button"
                          onClick={() => void askRename(item)}
                          aria-label={`Renomear ${item.title}`}
                          className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void askDelete(item)}
                          aria-label={`Apagar ${item.title}`}
                          className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-card hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
        <p className="flex items-start gap-1.5 border-t border-border px-4 py-3 text-[11.5px] leading-snug text-muted-foreground">
          <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          Só você vê suas conversas. Elas ficam criptografadas e podem ser apagadas a qualquer momento.
        </p>
      </aside>
    </>
  );
}
