"use client";

import { CheckCircle2, CircleDashed, Copy, Mail, Send } from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useSendGeneratedByEmail, useShareGeneratedLink } from "../hooks/use-documents";
import type { GeneratedDocument } from "../types";

const WIDTH = 280;

/** Envia o documento concluído ao paciente: e-mail do cadastro ou link para copiar. */
export function SendToPatientMenu({ document }: { document: GeneratedDocument }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const sendEmail = useSendGeneratedByEmail();
  const shareLink = useShareGeneratedLink();
  const busy = sendEmail.isPending || shareLink.isPending;

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) window.setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const height = menuRef.current?.offsetHeight ?? 0;
    const margin = 8;
    const left = Math.min(Math.max(margin, rect.right - WIDTH), window.innerWidth - WIDTH - margin);
    const top =
      rect.bottom + 6 + height + margin <= window.innerHeight
        ? rect.bottom + 6
        : Math.max(margin, rect.top - height - 6);
    setPosition({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.setTimeout(() => menuRef.current?.querySelector<HTMLButtonElement>("[role='menuitem']")?.focus(), 0);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) close();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
    };
    window.document.addEventListener("pointerdown", onPointerDown);
    window.document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.document.removeEventListener("pointerdown", onPointerDown);
      window.document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [close, open, updatePosition]);

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      close(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []);
    const current = items.indexOf(window.document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(current + step + items.length) % items.length]?.focus();
  };

  const itemClass =
    "flex w-full items-start gap-2.5 rounded-[10px] px-3 py-2 text-left text-popover-foreground outline-none transition hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40";

  const menu = open ? (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Enviar ${document.title} ao paciente`}
      onKeyDown={onMenuKeyDown}
      className="fixed z-[100] rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-[0_24px_60px_-20px_rgba(0,0,0,0.35)]"
      style={{ left: position.left, top: position.top, width: WIDTH }}
    >
      <p className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
        Enviar ao paciente · link pessoal, vale 72 horas
      </p>
      <div className="pt-1">
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            close();
            sendEmail.mutate(document.public_id);
          }}
        >
          <Mail className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="block text-[13.5px] font-medium">Enviar por e-mail</span>
            <span className="block text-xs text-muted-foreground">Para o e-mail do cadastro</span>
          </span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            close();
            shareLink.mutate(document.public_id);
          }}
        >
          <Copy className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="block text-[13.5px] font-medium">Copiar link</span>
            <span className="block text-xs text-muted-foreground">Para mandar por WhatsApp ou outro canal</span>
          </span>
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Enviar ${document.title} ao paciente`}
        data-hint="Enviar ao paciente"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy}
        onClick={() => !busy && setOpen((value) => !value)}
        className="rounded-md p-2 text-primary transition hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 aria-busy:opacity-60"
      >
        <Send className="h-4 w-4" />
      </button>
      {typeof window !== "undefined" && menu ? createPortal(menu, window.document.body) : null}
    </>
  );
}

function shortDate(value: string) {
  return new Date(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/** O que aconteceu com o documento do lado do paciente: não enviado, enviado ou baixado. */
export function DeliveryState({ document }: { document: GeneratedDocument }) {
  if (document.status !== "completed") {
    return <span className="text-muted-foreground">—</span>;
  }
  if (document.downloaded_at) {
    return (
      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Baixado em {shortDate(document.downloaded_at)}
      </span>
    );
  }
  if (document.shared_at) {
    return (
      <span className="block">
        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          Enviado em {shortDate(document.shared_at)}
        </span>
        <span className="mt-0.5 block text-[11px] text-muted-foreground">
          Ainda não baixou{document.link_expired ? " · link vencido" : ""}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
      Não enviado
    </span>
  );
}
