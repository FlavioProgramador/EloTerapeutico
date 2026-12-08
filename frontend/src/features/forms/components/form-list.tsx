"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Archive, Copy, Eye, MoreHorizontal, Pencil, RotateCcw, Send, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { TherapeuticForm } from "../types";

export type FormMenuAction = "edit" | "duplicate" | "archive" | "restore" | "remove";

interface RowProps {
  form: TherapeuticForm;
  canManage: boolean;
  canSend: boolean;
  onOpen: () => void;
  onSend: () => void;
  onAction: (action: FormMenuAction) => void;
  /** Abre o painel de respostas na aba do contador clicado. */
  onResponses: (counter: "waiting" | "answered") => void;
}

const MENU_WIDTH = 200;

function RowMenu({ form, onAction }: Pick<RowProps, "form" | "onAction">) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const archived = form.status === "archived";

  useEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = trigger.current?.getBoundingClientRect();
      const height = menu.current?.offsetHeight ?? 0;
      if (!rect) return;
      const below = rect.bottom + 6 + height + 8 <= window.innerHeight;
      setPlace({ left: Math.max(8, rect.right - MENU_WIDTH), top: below ? rect.bottom + 6 : Math.max(8, rect.top - height - 6) });
    };
    position();
    menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  const items: Array<[FormMenuAction, string, typeof Pencil]> = [
    ["edit", "Editar", Pencil],
    ["duplicate", "Duplicar", Copy],
    archived ? ["restore", "Restaurar", RotateCcw] : ["archive", "Arquivar", Archive],
    ["remove", "Excluir", Trash2],
  ];
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={`Mais ações de ${form.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="grid size-10 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MoreHorizontal className="size-4.5" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menu}
              role="menu"
              aria-label={`Ações de ${form.name}`}
              onKeyDown={onKeyDown}
              style={{ ...place, width: MENU_WIDTH }}
              className="fixed z-50 rounded-2xl border border-border bg-popover p-1.5 shadow-xl"
            >
              {items.map(([action, label, Icon]) => (
                <button
                  key={action}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onAction(action);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13.5px] outline-none hover:bg-secondary focus-visible:bg-secondary",
                    action === "remove" && "text-danger hover:bg-danger-soft focus-visible:bg-danger-soft",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" /> {label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/** Uma linha por formulário: fica alinhada com um ou com cinquenta. */
export function FormRow({ form, canManage, canSend, onOpen, onSend, onAction, onResponses }: RowProps) {
  const active = form.status === "active";
  const fresh = form.new_count ?? 0;
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4 sm:px-5">
      <button
        type="button"
        onClick={onOpen}
        className="group min-w-0 flex-1 basis-64 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[15px] font-medium group-hover:underline">{form.name}</span>
          {fresh ? (
            <span className="shrink-0 rounded-full bg-success-soft px-2 py-px text-[11px] font-medium text-success">
              {fresh} {fresh === 1 ? "nova" : "novas"}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
          {form.category_display} · {form.fields_count} {form.fields_count === 1 ? "pergunta" : "perguntas"} · atualizado em{" "}
          {new Date(form.updated_at).toLocaleDateString("pt-BR")}
        </span>
      </button>
      {form.waiting_count !== null && form.answered_count !== null ? (
        <dl className="flex gap-2 text-center">
          {(
            [
              ["waiting", "Aguardando", form.waiting_count, "text-warning"],
              ["answered", "Respondidos", form.answered_count, "text-success"],
            ] as const
          ).map(([counter, label, value, tone]) => (
            <div key={label} className="w-24">
              <dt className="sr-only">{label}</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => onResponses(counter)}
                  aria-label={`${label}: ${value}. Ver ${counter === "waiting" ? "quem não respondeu" : "as respostas"} de ${form.name}`}
                  className="flex w-full flex-col items-center rounded-xl border border-transparent py-1 transition hover:border-border hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={cn("text-[17px] font-medium tabular-nums", value ? tone : "text-muted-foreground")}>{value}</span>
                  <span aria-hidden="true" className="text-xs text-muted-foreground">
                    {label}
                  </span>
                </button>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="flex items-center gap-1.5 max-sm:w-full max-sm:justify-end">
        <Button size="sm" variant="ghost" leftIcon={<Eye className="size-4" />} onClick={onOpen}>
          Ver
        </Button>
        {canSend && active ? (
          <Button size="sm" variant="outline" leftIcon={<Send className="size-4" />} onClick={onSend}>
            Enviar
          </Button>
        ) : null}
        {canManage ? <RowMenu form={form} onAction={onAction} /> : null}
      </div>
    </li>
  );
}
