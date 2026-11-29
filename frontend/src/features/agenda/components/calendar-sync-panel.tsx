"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarArrowDown, CalendarArrowUp, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

interface CalendarSyncState {
  feed_enabled: boolean;
  feed_url: string;
  feed_last_access_at: string | null;
  import_enabled: boolean;
  import_host: string;
  last_import_at: string | null;
  last_import_ok: boolean;
  last_import_error: string;
  busy_blocks: number;
}

type Action = "enable_feed" | "rotate_feed" | "disable_feed" | "set_import" | "sync_import" | "disable_import";

const KEY = ["agenda", "calendar-sync"] as const;
const when = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** Aba "Calendários": sessões no Google/Outlook (feed iCal) e horários ocupados da agenda pessoal. */
export function CalendarSyncPanel() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [importUrl, setImportUrl] = useState("");
  const state = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<CalendarSyncState>("scheduling/calendar-sync/")).data,
  });
  const run = useMutation({
    mutationFn: async ({ action, url }: { action: Action; url?: string }) =>
      (await api.post<CalendarSyncState>("scheduling/calendar-sync/", { action, url })).data,
    onSuccess: (data, { action }) => {
      queryClient.setQueryData(KEY, data);
      void queryClient.invalidateQueries({ queryKey: ["agenda"] });
      const messages: Partial<Record<Action, string>> = {
        enable_feed: "Link do calendário criado.",
        rotate_feed: "Novo link criado. O anterior parou de funcionar.",
        disable_feed: "Link do calendário desligado.",
        disable_import: "Agenda pessoal desconectada e bloqueios importados removidos.",
      };
      if (action === "set_import" || action === "sync_import") {
        if (data.last_import_ok) toast.success(`Agenda pessoal atualizada: ${data.busy_blocks} horário(s) ocupado(s).`);
        else toast.error(data.last_import_error || "Não foi possível ler a agenda pessoal.");
        if (action === "set_import") setImportUrl("");
      } else if (messages[action]) {
        toast.success(messages[action]);
      }
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")),
  });

  if (state.isLoading) {
    return <div className="h-72 animate-pulse rounded-3xl bg-muted" aria-busy="true" aria-label="Carregando calendários" />;
  }
  if (state.isError || !state.data) {
    const forbidden = (state.error as { response?: { status?: number } })?.response?.status === 403;
    return (
      <p role="alert" className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
        {forbidden ? (
          "A integração de calendário é para quem atende."
        ) : (
          <>
            Não foi possível carregar os calendários.{" "}
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => state.refetch()}>
              Tentar de novo
            </button>
          </>
        )}
      </p>
    );
  }

  const data = state.data;
  const localOnly = /^http:\/\/(localhost|127\.0\.0\.1)/.test(data.feed_url);
  const busy = run.isPending;

  return (
    <section aria-labelledby="calendars-title" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <div>
        <h2 id="calendars-title" className="text-lg font-medium tracking-tight">
          Calendários
        </h2>
        <p className="max-w-[66ch] text-sm text-muted-foreground">
          Veja suas sessões no Google Agenda ou no Outlook do celular e deixe o Elo saber quando você tem compromissos
          pessoais, para não oferecer esses horários.
        </p>
      </div>

      <article className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-3xl border border-border bg-card p-4 sm:p-5">
        <h3 className="inline-flex items-center gap-2 text-base font-medium">
          <CalendarArrowUp className="h-4 w-4 text-primary" aria-hidden="true" /> Suas sessões no Google ou Outlook
        </h3>
        <p className="text-sm text-muted-foreground">
          Um link secreto que o seu calendário assina. O título mostra só as iniciais do paciente (ex.: “Sessão · C.F.”).
        </p>
        {data.feed_enabled && data.feed_url ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-3 py-2 text-xs">{data.feed_url}</code>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Copy className="h-3.5 w-3.5" />}
                onClick={() =>
                  navigator.clipboard
                    .writeText(data.feed_url)
                    .then(() => toast.success("Link copiado"))
                    .catch(() => toast.error("Não foi possível copiar."))
                }
              >
                Copiar
              </Button>
            </div>
            {localOnly ? (
              <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
                Este link é do ambiente local: o Google e o Outlook só conseguem assinar o endereço público do Elo.
              </p>
            ) : null}
            <ul className="grid gap-1 text-xs text-muted-foreground">
              <li>
                <strong className="font-medium text-foreground">Google Agenda:</strong> no computador, “Outras agendas” → “+”
                → “Do URL” e cole o link.
              </li>
              <li>
                <strong className="font-medium text-foreground">Outlook:</strong> “Adicionar calendário” → “Assinar da Web”
                e cole o link.
              </li>
              <li>O Google atualiza assinaturas a cada algumas horas; o Outlook, com mais frequência.</li>
              {data.feed_last_access_at ? (
                <li>Último acesso do seu calendário: {when.format(new Date(data.feed_last_access_at))}.</li>
              ) : null}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: "Gerar um novo link?",
                    description: "O link atual para de funcionar. Use isso se ele foi compartilhado por engano.",
                    confirmLabel: "Gerar novo link",
                  });
                  if (ok) run.mutate({ action: "rotate_feed" });
                }}
              >
                Gerar novo link
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => run.mutate({ action: "disable_feed" })}>
                Desligar
              </Button>
            </div>
          </>
        ) : (
          <div>
            <Button onClick={() => run.mutate({ action: "enable_feed" })} isLoading={busy}>
              Criar link do calendário
            </Button>
          </div>
        )}
      </article>

      <article className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-3xl border border-border bg-card p-4 sm:p-5">
        <h3 className="inline-flex items-center gap-2 text-base font-medium">
          <CalendarArrowDown className="h-4 w-4 text-primary" aria-hidden="true" /> Bloquear horários da agenda pessoal
        </h3>
        <p className="text-sm text-muted-foreground">
          O Elo lê só os horários ocupados (sem títulos) e os marca como bloqueio. Assim a agenda online e as novas
          sessões não caem em cima dos seus compromissos. Atualiza a cada 30 minutos.
        </p>
        {data.import_enabled ? (
          <div className="grid gap-2">
            <p className="text-sm">
              Conectada a <strong className="font-medium">{data.import_host}</strong> ·{" "}
              {data.busy_blocks} horário(s) ocupado(s) à frente
            </p>
            {data.last_import_at ? (
              <p className={cn("text-xs", data.last_import_ok ? "text-muted-foreground" : "text-danger")} role={data.last_import_ok ? undefined : "alert"}>
                {data.last_import_ok
                  ? `Última atualização: ${when.format(new Date(data.last_import_at))}.`
                  : `Falhou em ${when.format(new Date(data.last_import_at))}: ${data.last_import_error}`}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                isLoading={busy && run.variables?.action === "sync_import"}
                onClick={() => run.mutate({ action: "sync_import" })}
              >
                Atualizar agora
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => run.mutate({ action: "disable_import" })}>
                Desconectar
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              run.mutate({ action: "set_import", url: importUrl });
            }}
          >
            <label className="text-sm font-medium" htmlFor="calendar-import-url">
              Endereço secreto em formato iCal
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="calendar-import-url"
                type="url"
                inputMode="url"
                required
                autoComplete="off"
                spellCheck={false}
                placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
                className={cn("min-w-0 flex-1", fieldControlClass)}
              />
              <Button type="submit" isLoading={busy}>
                Conectar
              </Button>
            </div>
            <ul className="grid gap-1 text-xs text-muted-foreground">
              <li>
                <strong className="font-medium text-foreground">Google Agenda:</strong> Configurações → sua agenda →
                “Endereço secreto no formato iCal”.
              </li>
              <li>
                <strong className="font-medium text-foreground">Outlook:</strong> Configurações → Calendário → Calendários
                compartilhados → Publicar um calendário → link ICS.
              </li>
              <li>Trate esse endereço como senha: quem o tiver vê sua agenda pessoal.</li>
            </ul>
          </form>
        )}
      </article>
    </section>
  );
}
