"use client";

import { Check, ChevronDown, Database, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { TASK_ICONS } from "./lia-tasks";
import { TaskIcon } from "./lia-ui";

/** Menu que troca a tarefa da conversa. */
export function TaskMenu({ ws }: { ws: LiaWorkspaceController }) {
  const { menuRef, menuOpen, setMenuOpen, tasks, task, chooseTask } = ws;

  return (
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
  );
}

/** Fontes do consultório que a Lia pode consultar nesta conversa. */
export function SourceToggles({ ws }: { ws: LiaWorkspaceController }) {
  const { availableSources, selectedSources, toggleSource } = ws;

  return (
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
  );
}
