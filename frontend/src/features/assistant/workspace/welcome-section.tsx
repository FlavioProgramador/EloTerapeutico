"use client";

import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { LiaBriefing } from "../lia-briefing";
import { TASK_ICONS, TASK_SHORTCUTS } from "./lia-tasks";
import { LiaOrb } from "./lia-ui";

/** Tela inicial: saudação, resumo do dia, tarefas e atalhos. */
export function WelcomeSection({ ws }: { ws: LiaWorkspaceController }) {
  const { firstName, tasks, task, setTaskKey, chooseTask, applyShortcut, send } = ws;

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-y-auto py-4 text-center ![scrollbar-width:none] sm:py-5 [&::-webkit-scrollbar]:hidden">
      {/* m-auto centraliza sem cortar o topo quando o conteúdo passa da altura. */}
      <div className="m-auto flex w-full flex-col items-center">
        <LiaOrb className="size-12 sm:size-14 [@media(max-height:900px)]:hidden" />
        <p className="mt-4 flex items-center gap-2 text-[11px] [@media(max-height:900px)]:mt-0 font-medium uppercase tracking-[0.16em] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-success shadow-[0_0_10px_hsl(var(--success))]" />
          Lia · assistente do consultório
        </p>
        <h1 className="mt-2 text-[clamp(26px,3.4vw,40px)] font-medium leading-[1.05] tracking-[-0.035em] [text-wrap:balance]">
          Como posso ajudar hoje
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
        <p className="mx-auto mt-2 max-w-[52ch] text-[14px] text-muted-foreground [@media(max-height:900px)]:hidden">
          Consulto sua agenda e o financeiro, escrevo mensagens e
          documentos e preparo agendamentos e cobranças. Nada é feito
          sem a sua confirmação.
        </p>

        <div className="mt-5 w-full">
          <LiaBriefing
            onAsk={(prompt) => {
              setTaskKey("livre");
              void send(prompt, "livre");
            }}
          />
        </div>

        <div
          role="group"
          aria-label="Tarefas da Lia"
          className="mt-4 flex w-full flex-wrap justify-center gap-2"
        >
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
                  "lia-glass inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-[13px] font-medium transition duration-200 hover:ring-1 hover:ring-primary/35",
                  active && "bg-primary-soft/70 ring-1 ring-primary/55",
                )}
              >
                <span className="grid size-7 place-items-center rounded-full bg-secondary text-primary">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                {item.title}
              </button>
            );
          })}
        </div>
        {task?.description && (
          <p className="mt-2.5 text-[12.5px] text-muted-foreground">{task.description}</p>
        )}

        <div className="mt-3 flex flex-wrap justify-center gap-2 [@media(max-height:1100px)]:[&>*:nth-child(n+5)]:hidden">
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
  );
}
