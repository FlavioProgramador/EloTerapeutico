"use client";

import {
  Archive,
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { fieldSelectClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";
import { NotificationListItem } from "./notification-list-item";
import { NOTIFICATION_CATEGORIES, dayGroupLabel } from "./notification-meta";
import { NotificationPreferencesPanel } from "./notification-preferences-panel";
import type { InAppNotification, NotificationCategory } from "./types";
import {
  useArchiveNotification,
  useArchiveReadNotifications,
  useMarkNotificationRead,
  useMarkNotificationUnread,
  useNotifications,
  useReadAllNotifications,
  useUnreadNotificationsCount,
} from "./use-communications";

type View = "inbox" | "preferences";
type ReadFilter = "all" | "unread" | "read" | "archived";

const PAGE_SIZE = 20;
const cardClass =
  "overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]";

function groupByDay(items: InAppNotification[]) {
  const groups: Array<{ label: string; items: InAppNotification[] }> = [];
  for (const item of items) {
    const label = dayGroupLabel(item.created_at);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export function NotificationsPage() {
  const [view, setView] = useState<View>("inbox");
  const [readFilter, setReadFilter] = useState<ReadFilter>("all");
  const [category, setCategory] = useState<NotificationCategory | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const filters = useMemo(
    () => ({
      page,
      page_size: PAGE_SIZE,
      is_read: readFilter === "unread" ? "false" : readFilter === "read" ? "true" : undefined,
      archived: readFilter === "archived" ? "true" : undefined,
      category: category || undefined,
      search: search || undefined,
    }),
    [category, page, readFilter, search],
  );
  const notifications = useNotifications(filters, view === "inbox");
  const unread = useUnreadNotificationsCount();
  const markRead = useMarkNotificationRead();
  const markUnread = useMarkNotificationUnread();
  const archive = useArchiveNotification();
  const readAll = useReadAllNotifications();
  const archiveRead = useArchiveReadNotifications();

  const total = notifications.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const items = notifications.data?.results ?? [];
  const groups = useMemo(() => groupByDay(items), [items]);
  const unreadCount = unread.data ?? 0;
  const filtered = readFilter !== "all" || Boolean(category) || Boolean(search);
  const busy = markRead.isPending || markUnread.isPending || archive.isPending;

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function changeFilter<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setPage(1);
    };
  }

  return (
    <div className="mx-auto grid max-w-[1100px] grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Notificações"
        description="Avisos da agenda, do financeiro, da sua assinatura e da segurança da conta, sem conteúdo clínico."
        actions={
          view === "inbox" ? (
            <>
              <Button
                variant="outline"
                onClick={() => archiveRead.mutate(undefined)}
                disabled={archiveRead.isPending}
                leftIcon={<Archive className="size-4" />}
              >
                Arquivar lidas
              </Button>
              <Button
                onClick={() => readAll.mutate(undefined)}
                disabled={readAll.isPending || unreadCount === 0}
                leftIcon={
                  readAll.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CheckCheck className="size-4" />
                  )
                }
              >
                Marcar todas como lidas
              </Button>
            </>
          ) : null
        }
      />

      <SegmentedTabs<View>
        ariaLabel="Seções de notificações"
        value={view}
        onChange={setView}
        items={[
          { id: "inbox", label: "Caixa de entrada", icon: Inbox, count: unreadCount || null },
          { id: "preferences", label: "Preferências", icon: SlidersHorizontal },
        ]}
      />

      {view === "preferences" ? (
        <section className={cardClass} aria-label="Preferências de notificação">
          <NotificationPreferencesPanel />
        </section>
      ) : (
        <section className={cardClass} aria-label="Lista de notificações">
          <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
            <SegmentedTabs<ReadFilter>
              ariaLabel="Filtrar por leitura"
              variant="filter"
              size="sm"
              value={readFilter}
              onChange={changeFilter(setReadFilter)}
              items={[
                { id: "all", label: "Todas" },
                { id: "unread", label: "Não lidas" },
                { id: "read", label: "Lidas" },
                { id: "archived", label: "Arquivadas" },
              ]}
            />
            <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_12rem]">
              <SearchField
                value={searchInput}
                onChange={setSearchInput}
                placeholder="Buscar nas notificações"
              />
              <select
                value={category}
                onChange={(event) =>
                  changeFilter(setCategory)(event.target.value as NotificationCategory | "")
                }
                aria-label="Filtrar por assunto"
                className={cn(fieldSelectClass, "min-h-10 [&:is(select)]:h-10")}
              >
                <option value="">Todos os assuntos</option>
                {NOTIFICATION_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {notifications.isLoading && <ListSkeleton />}

          {notifications.isError && (
            <div className="grid place-items-center gap-3 px-6 py-16 text-center" role="alert">
              <p className="text-sm text-muted-foreground">
                Não foi possível carregar as notificações.
              </p>
              <Button variant="outline" size="sm" onClick={() => notifications.refetch()}>
                <RotateCcw className="mr-1.5 size-4" aria-hidden="true" /> Tentar de novo
              </Button>
            </div>
          )}

          {notifications.isSuccess && items.length === 0 && (
            <div className="grid place-items-center gap-1.5 px-6 py-16 text-center">
              <span className="mb-1 grid size-11 place-items-center rounded-full bg-secondary text-muted-foreground">
                <Bell className="size-5" aria-hidden="true" />
              </span>
              <p className="text-sm font-medium">
                {filtered ? "Nada encontrado com esses filtros" : "Você não tem notificações"}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {filtered
                  ? "Tente outro assunto ou limpe a busca."
                  : "Quando a equipe mexer na sua agenda, um paciente responder ou houver algo na sua conta, o aviso aparece aqui."}
              </p>
              {filtered && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    setReadFilter("all");
                    setCategory("");
                    setSearchInput("");
                    setPage(1);
                  }}
                >
                  Limpar filtros
                </Button>
              )}
            </div>
          )}

          {groups.map((group) => (
            <div key={group.label}>
              <h2 className="border-b border-border bg-background-subtle px-5 py-2 text-xs font-medium text-muted-foreground">
                {group.label}
              </h2>
              <ul className="divide-y divide-border border-b border-border last:border-b-0">
                {group.items.map((notification) => (
                  <NotificationListItem
                    key={notification.public_id}
                    notification={notification}
                    busy={busy}
                    onOpen={() => {
                      if (!notification.is_read) markRead.mutate(notification.public_id);
                    }}
                    onToggleRead={() =>
                      notification.is_read
                        ? markUnread.mutate(notification.public_id)
                        : markRead.mutate(notification.public_id)
                    }
                    onArchive={() => archive.mutate(notification.public_id)}
                  />
                ))}
              </ul>
            </div>
          ))}

          {total > PAGE_SIZE && (
            <nav
              className="flex items-center justify-between gap-3 border-t border-border px-5 py-3"
              aria-label="Paginação das notificações"
            >
              <span className="text-xs text-muted-foreground">
                Página {page} de {totalPages} · {total} notificações
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Página anterior"
                  disabled={page <= 1 || notifications.isFetching}
                  onClick={() => setPage((value) => value - 1)}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Próxima página"
                  disabled={page >= totalPages || notifications.isFetching}
                  onClick={() => setPage((value) => value + 1)}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="divide-y divide-border" aria-busy="true" aria-label="Carregando notificações">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="flex gap-4 px-5 py-4">
          <div className="size-9 animate-pulse rounded-full bg-muted/70" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted/70" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-muted/60" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-muted/50" />
          </div>
        </div>
      ))}
    </div>
  );
}
