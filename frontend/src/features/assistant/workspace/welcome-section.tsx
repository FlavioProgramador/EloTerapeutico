"use client";

import { Sparkles } from "lucide-react";

import { greeting } from "@/features/dashboard/overview/format";
import { cn } from "@/lib/utils";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { useSuggestions } from "../hooks/use-suggestions";
import { LiaBriefing } from "../lia-briefing";
import { LiaSuggestions } from "../lia-suggestions";
import { greetingText } from "../suggestions";
import { Composer } from "./composer";
import { LiaScene } from "./lia-scene";
import { TASK_ICONS, TASK_SHORTCUTS } from "./lia-tasks";

/** Tela inicial: a Lia na janela, caixa de mensagem, tarefas e resumo do dia. */
export function WelcomeSection({ ws }: { ws: LiaWorkspaceController }) {
  const { firstName, tasks, task, setTaskKey, chooseTask, applyShortcut, send } = ws;
  const { briefing, pending, hidden } = useSuggestions();
  const shortcuts = TASK_SHORTCUTS[task?.key ?? ""] ?? [];

  function ask(prompt: string) {
    setTaskKey("livre");
    void send(prompt, "livre");
  }

  return (
    <section className="min-h-0 flex-1 overflow-y-auto pb-8 pt-3 ![scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="grid items-end overflow-hidden rounded-[28px] bg-[hsl(var(--lia-wall))] sm:grid-cols-[minmax(0,1fr)_minmax(200px,280px)] sm:gap-4 sm:pl-9">
        <div className="self-center px-5 pt-6 sm:px-0 sm:py-8">
          <h1 className="text-[clamp(28px,4vw,42px)] font-medium leading-[1.06] tracking-[-0.035em] [text-wrap:balance]">
            {greeting(new Date())}
            {firstName ? (
              <>
                , <span className="font-serif text-[1.08em] italic tracking-[-0.01em]">{firstName}.</span>
              </>
            ) : (
              "."
            )}
          </h1>
          <p className="mt-3 max-w-[44ch] text-[15px] leading-relaxed text-foreground/80 [text-wrap:pretty]">
            {briefing.data
              ? greetingText(briefing.data, pending.length, hidden)
              : "Consulto sua agenda e o financeiro, escrevo mensagens e documentos e preparo agendamentos e cobranças."}{" "}
            Nada é feito sem a sua confirmação.
          </p>
        </div>
        <LiaScene
          mood={briefing.data && pending.length + hidden === 0 ? "resting" : "idle"}
          className="mx-auto w-[62%] max-w-[260px] sm:w-full sm:max-w-none"
        />
      </div>

      <div className="relative -mt-4 sm:mx-6">
        <Composer ws={ws} />
      </div>

      <div role="group" aria-label="Tarefas da Lia" className="flex flex-wrap justify-center gap-2">
        {tasks.map((item) => {
          const Icon = TASK_ICONS[item.key] ?? Sparkles;
          const active = item.key === task?.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              title={item.description}
              onClick={() => chooseTask(item)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-[13.5px] font-medium transition hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-primary/60 bg-primary-soft" : "border-border bg-card",
              )}
            >
              <Icon className="h-4 w-4 text-primary" />
              {item.title}
            </button>
          );
        })}
      </div>

      {shortcuts.length > 0 && (
        <div className="mt-3 flex flex-wrap justify-center gap-x-1 gap-y-0.5">
          {shortcuts.slice(0, 5).map((shortcut) => (
            <button
              key={shortcut}
              type="button"
              onClick={() => applyShortcut(shortcut)}
              className="min-h-9 rounded-full px-3 text-[13px] text-muted-foreground underline decoration-border underline-offset-4 transition hover:text-foreground hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {shortcut}
            </button>
          ))}
        </div>
      )}

      <div className="mt-8 grid gap-6">
        <LiaSuggestions onAsk={ask} />
        <LiaBriefing onAsk={ask} />
      </div>
    </section>
  );
}
