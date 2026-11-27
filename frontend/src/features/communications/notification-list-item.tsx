"use client";

import { Archive, ArrowUpRight, MailCheck, MailOpen } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { NotificationIcon } from "./notification-icon";
import { categoryLabel, relativeTime, safeInternalHref } from "./notification-meta";
import type { InAppNotification } from "./types";

const actionClass =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function NotificationListItem({
  notification,
  busy,
  onOpen,
  onToggleRead,
  onArchive,
}: {
  notification: InAppNotification;
  busy: boolean;
  onOpen: () => void;
  onToggleRead: () => void;
  onArchive: () => void;
}) {
  const archived = Boolean(notification.archived_at);
  const unread = !notification.is_read && !archived;
  const href = safeInternalHref(notification.internal_url);
  const urgent = notification.priority === "high" || notification.priority === "critical";

  return (
    <li className={cn("relative flex gap-4 px-5 py-4", unread && "bg-primary-soft/40")}>
      {unread && (
        <span className="absolute left-2 top-6 size-1.5 rounded-full bg-primary" aria-hidden="true" />
      )}
      <NotificationIcon category={notification.category} priority={notification.priority} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className={cn("text-sm", unread ? "font-semibold" : "font-medium text-foreground/85")}>
            {notification.title}
            {unread && <span className="sr-only"> (não lida)</span>}
          </h3>
          <time
            dateTime={notification.created_at}
            title={new Date(notification.created_at).toLocaleString("pt-BR")}
            className="shrink-0 text-xs text-muted-foreground"
          >
            {relativeTime(notification.created_at)}
          </time>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{notification.message}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-1 gap-y-2">
          <span className="mr-2 text-xs text-muted-foreground">
            {categoryLabel(notification.category)}
            {urgent && (
              <span className={cn("ml-2 font-medium", notification.priority === "critical" ? "text-danger" : "text-warning")}>
                · {notification.priority === "critical" ? "Urgente" : "Pede atenção"}
              </span>
            )}
          </span>
          {href && (
            <Link
              href={href}
              onClick={onOpen}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-foreground px-3 text-xs font-medium text-background transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {notification.action_label || "Abrir"}
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
          {!archived && (
            <button type="button" disabled={busy} onClick={onToggleRead} className={actionClass}>
              {notification.is_read ? (
                <MailOpen className="size-3.5" aria-hidden="true" />
              ) : (
                <MailCheck className="size-3.5" aria-hidden="true" />
              )}
              {notification.is_read ? "Marcar como não lida" : "Marcar como lida"}
            </button>
          )}
          {!archived && (
            <button type="button" disabled={busy} onClick={onArchive} className={actionClass}>
              <Archive className="size-3.5" aria-hidden="true" /> Arquivar
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
