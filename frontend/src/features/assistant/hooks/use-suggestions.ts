"use client";

import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";

import { getAssistantBriefing } from "../api";
import { dismiss, dismissScope, parseDismissed, pendingSuggestions, readDismissed, restoreDismissed, subscribeDismissed, tipKey } from "../suggestions";

export const BRIEFING_KEY = ["assistant", "briefing"] as const;

/** Resumo do dia e sugestões ainda não dispensadas. Vem do banco: nada passa pela IA. */
export function useSuggestions() {
  const { user } = useAuth();
  const { activeOrganization } = useOrganization();
  const briefing = useQuery({
    queryKey: BRIEFING_KEY,
    queryFn: getAssistantBriefing,
    staleTime: 2 * 60_000,
  });
  const raw = useSyncExternalStore(subscribeDismissed, readDismissed, () => null);
  const scope = dismissScope(briefing.data?.date ?? "", activeOrganization?.id ?? "", user?.id ?? "");
  const dismissed = parseDismissed(raw, scope);
  const pending = pendingSuggestions(briefing.data?.alerts ?? [], dismissed);

  return {
    briefing,
    pending,
    /** Dispensadas hoje, mas ainda sem solução. */
    hidden: (briefing.data?.alerts.length ?? 0) - pending.length,
    restore: () => restoreDismissed(scope),
    dismiss: (key: string) => dismiss(key, scope),
    /** Pendentes cujo balão ao lado do mascote ainda não foi fechado hoje. */
    tips: pending.filter((item) => !dismissed.includes(tipKey(item.key))).map((item) => item.key),
    dismissTip: (key: string) => dismiss(tipKey(key), scope),
  };
}
