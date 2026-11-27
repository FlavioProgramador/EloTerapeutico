"use client";

import { Loader2, Lock, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";
import { NotificationIcon } from "./notification-icon";
import {
  NOTIFICATION_CATEGORIES,
  buildPreferenceMatrix,
  isChannelLocked,
  type NotificationCategoryKey,
  type NotificationChannelKey,
  type PreferenceMatrix,
} from "./notification-meta";
import type { NotificationPreference } from "./types";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "./use-communications";

type PreferenceWithMeta = NotificationPreference & {
  email_available?: boolean;
  locked_channels?: Partial<Record<string, string[]>>;
};

const CHANNELS: Array<{ value: NotificationChannelKey; label: string }> = [
  { value: "in_app", label: "No sistema" },
  { value: "email", label: "E-mail" },
];

export function NotificationPreferencesPanel() {
  const preferencesQuery = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const preferences = preferencesQuery.data as PreferenceWithMeta | undefined;
  const saved = useMemo(
    () => (preferences ? buildPreferenceMatrix(preferences) : null),
    [preferences],
  );
  const [draft, setDraft] = useState<PreferenceMatrix | null>(null);

  useEffect(() => {
    setDraft(saved);
  }, [saved]);

  const dirty = Boolean(saved && draft && JSON.stringify(saved) !== JSON.stringify(draft));
  const emailAvailable = preferences?.email_available !== false;

  if (preferencesQuery.isLoading || (preferencesQuery.isSuccess && !draft)) {
    return (
      <div className="space-y-2 p-5" aria-busy="true" aria-label="Carregando preferências">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="h-14 animate-pulse rounded-xl bg-muted/60" />
        ))}
      </div>
    );
  }

  if (preferencesQuery.isError || !preferences || !draft) {
    return (
      <div className="grid place-items-center gap-3 px-6 py-14 text-center" role="alert">
        <p className="text-sm text-muted-foreground">
          Não foi possível carregar suas preferências de notificação.
        </p>
        <Button variant="outline" size="sm" onClick={() => preferencesQuery.refetch()}>
          <RotateCcw className="mr-1.5 size-4" aria-hidden="true" /> Tentar de novo
        </Button>
      </div>
    );
  }

  function toggle(category: NotificationCategoryKey, channel: NotificationChannelKey) {
    setDraft((current) =>
      current
        ? {
            ...current,
            [category]: { ...current[category], [channel]: !current[category][channel] },
          }
        : current,
    );
  }

  function save() {
    if (!draft) return;
    const category_preferences = Object.fromEntries(
      NOTIFICATION_CATEGORIES.map(({ value }) => [
        value,
        { in_app: draft[value].in_app, email: emailAvailable ? draft[value].email : false },
      ]),
    );
    update.mutate(
      { category_preferences },
      {
        onSuccess: () => toast.success("Preferências de notificação salvas."),
        onError: (error) =>
          toast.error(getPublicErrorMessage(error, "Não foi possível salvar. Tente novamente.")),
      },
    );
  }

  return (
    <div>
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-[15px] font-semibold">O que você quer receber</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Escolha, por assunto, onde cada aviso chega. Os textos nunca trazem conteúdo clínico.
          {!emailAvailable && " O envio por e-mail ainda não está disponível para a sua conta."}
        </p>
      </div>

      <table className="w-full text-left text-sm">
        <caption className="sr-only">Preferências de notificação por assunto e canal</caption>
        <thead className="hidden sm:table-header-group">
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="px-5 py-2.5 font-medium">Assunto</th>
            {CHANNELS.map((channel) => (
              <th key={channel.value} scope="col" className="w-28 px-3 py-2.5 text-center font-medium">
                {channel.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {NOTIFICATION_CATEGORIES.map((category) => (
            <tr key={category.value} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5 sm:table-row sm:p-0">
              <th scope="row" className="w-full font-normal sm:w-auto sm:px-5 sm:py-3.5">
                <span className="flex items-start gap-3">
                  <NotificationIcon category={category.value} size="sm" />
                  <span className="min-w-0">
                    <span className="block font-medium">{category.label}</span>
                    <span className="block text-xs leading-relaxed text-muted-foreground">
                      {category.description}
                    </span>
                  </span>
                </span>
              </th>
              {CHANNELS.map((channel) => {
                const locked = isChannelLocked(preferences, category.value, channel.value);
                const unavailable = channel.value === "email" && !emailAvailable;
                const checked = unavailable ? false : draft[category.value][channel.value];
                return (
                  <td key={channel.value} className="sm:px-3 sm:py-3.5 sm:text-center">
                    <span className="inline-flex items-center gap-2 pl-11 sm:pl-0">
                      <span className="text-xs text-muted-foreground sm:hidden">{channel.label}</span>
                      <PreferenceSwitch
                        checked={checked}
                        disabled={locked || unavailable || update.isPending}
                        locked={locked}
                        label={`${category.label}: ${channel.label}`}
                        onChange={() => toggle(category.value, channel.value)}
                      />
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5" aria-hidden="true" />
          Avisos de segurança sempre aparecem no sistema.
        </p>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={!dirty || update.isPending}
            onClick={() => setDraft(saved)}
          >
            Descartar
          </Button>
          <Button size="sm" disabled={!dirty || update.isPending} onClick={save}>
            {update.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
            Salvar preferências
          </Button>
        </div>
      </div>
    </div>
  );
}

function PreferenceSwitch({
  checked,
  disabled,
  locked,
  label,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  locked: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={locked ? `${label} (sempre ativo)` : label}
      title={locked ? "Sempre ativo por segurança" : undefined}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        checked ? "bg-success" : "bg-border-strong",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span
        className={cn(
          "absolute top-[3px] grid size-[18px] place-items-center rounded-full bg-white shadow transition-[left]",
          checked ? "left-[19px]" : "left-[3px]",
        )}
      >
        {locked && <Lock className="size-2.5 text-muted-foreground" aria-hidden="true" />}
      </span>
    </button>
  );
}
