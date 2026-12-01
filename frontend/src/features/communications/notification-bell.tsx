"use client";

import { Bell, Check, CheckCheck, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { NotificationIcon } from "./notification-icon";
import {
  categoryLabel,
  notificationSummary,
  relativeTime,
  safeInternalHref,
} from "./notification-meta";
import type { InAppNotification } from "./types";
import {
  useMarkNotificationRead,
  useNotifications,
  useReadAllNotifications,
  useUnreadNotificationsCount,
} from "./use-communications";

const PREVIEW_SIZE = 8;

/**
 * Sino do cabeçalho. Mostra só o tipo do aviso (nunca o texto gravado), porque
 * a lista fica visível para quem estiver perto da tela; o texto completo está
 * na central de notificações.
 */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const notifications = useNotifications({ page_size: PREVIEW_SIZE }, open);
  const unread = useUnreadNotificationsCount();
  const markRead = useMarkNotificationRead();
  const readAll = useReadAllNotifications();
  const count = unread.data ?? 0;
  const items = notifications.data?.results ?? [];

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="relative grid size-10 place-items-center rounded-full border border-border bg-card text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title="Notificações"
        aria-label={count ? `Notificações, ${count} não lidas` : "Notificações"}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Bell className="size-[17px]" aria-hidden="true" />
        {count > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-primary px-1 text-center font-mono text-xs font-semibold leading-[18px] text-primary-foreground ring-2 ring-background">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notificações recentes"
          className="fixed inset-x-3 top-20 z-50 overflow-hidden sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[24rem] rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl shadow-black/10"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Notificações</p>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {count === 0
                  ? "Tudo em dia"
                  : `${count} não lida${count === 1 ? "" : "s"}`}
              </p>
            </div>
            <button
              type="button"
              disabled={!count || readAll.isPending}
              onClick={() => readAll.mutate(undefined)}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-primary transition hover:bg-primary-soft disabled:pointer-events-none disabled:opacity-40"
            >
              {readAll.isPending ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="size-3.5" aria-hidden="true" />
              )}
              Marcar todas como lidas
            </button>
          </div>

          <div className="max-h-[26rem] overflow-y-auto">
            {notifications.isLoading && <BellSkeleton />}

            {notifications.isError && (
              <div className="grid gap-3 px-6 py-8 text-center" role="alert">
                <p className="text-sm text-muted-foreground">
                  Não foi possível carregar as notificações.
                </p>
                <button
                  type="button"
                  onClick={() => notifications.refetch()}
                  className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" /> Tentar de novo
                </button>
              </div>
            )}

            {notifications.isSuccess && items.length === 0 && (
              <div className="grid gap-1 px-6 py-10 text-center">
                <Bell className="mx-auto mb-1 size-5 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-medium">Nenhuma notificação por aqui</p>
                <p className="text-xs text-muted-foreground">
                  Avisos da agenda, do financeiro e da sua conta aparecem aqui.
                </p>
              </div>
            )}

            {items.length > 0 && (
              <ul className="divide-y divide-border">
                {items.map((notification) => (
                  <BellItem
                    key={notification.public_id}
                    notification={notification}
                    onOpen={() => {
                      if (!notification.is_read) markRead.mutate(notification.public_id);
                      setOpen(false);
                    }}
                    onMarkRead={() => markRead.mutate(notification.public_id)}
                  />
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/dashboard/notificacoes"
            onClick={() => setOpen(false)}
            className="block border-t border-border px-4 py-3 text-center text-xs font-medium text-primary transition hover:bg-secondary"
          >
            Ver todas e ajustar preferências
          </Link>
        </div>
      )}
    </div>
  );
}

function BellItem({
  notification,
  onOpen,
  onMarkRead,
}: {
  notification: InAppNotification;
  onOpen: () => void;
  onMarkRead: () => void;
}) {
  const unread = !notification.is_read;
  const href = safeInternalHref(notification.internal_url) ?? "/dashboard/notificacoes";
  const summary = notificationSummary(notification.notification_type, notification.category);

  return (
    <li className={cn("group relative flex items-start gap-3 px-4 py-3", unread && "bg-primary-soft/50")}>
      {unread && (
        <span className="absolute left-1.5 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-primary" aria-hidden="true" />
      )}
      <NotificationIcon category={notification.category} priority={notification.priority} size="sm" />
      <Link
        href={href}
        onClick={onOpen}
        className="min-w-0 flex-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring after:absolute after:inset-0"
      >
        <span className={cn("block text-[13.5px] leading-snug", unread ? "font-semibold" : "text-muted-foreground")}>
          {summary}
          {unread && <span className="sr-only"> (não lida)</span>}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {categoryLabel(notification.category)} · {relativeTime(notification.created_at)}
        </span>
      </Link>
      {unread && (
        <button
          type="button"
          onClick={onMarkRead}
          className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground opacity-100 transition hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          aria-label="Marcar como lida"
          title="Marcar como lida"
        >
          <Check className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function BellSkeleton() {
  return (
    <div className="space-y-1 p-3" aria-busy="true" aria-label="Carregando notificações">
      {Array.from({ length: 3 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 px-1 py-2">
          <div className="size-8 animate-pulse rounded-full bg-muted/70" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-3/4 animate-pulse rounded bg-muted/70" />
            <div className="h-2.5 w-1/3 animate-pulse rounded bg-muted/60" />
          </div>
        </div>
      ))}
    </div>
  );
}
