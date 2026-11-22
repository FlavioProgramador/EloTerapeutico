"use client";

import { useQuery } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { api } from "@/lib/api";

import type { DashboardOverview, OverviewDays } from "./types";

export async function fetchOverview(days: OverviewDays) {
  const response = await api.get<DashboardOverview>("reports/overview/", {
    params: { days },
  });
  return response.data;
}

/**
 * Visão geral agregada do painel. A chave inclui a organização ativa para que a
 * troca de consultório nunca mostre números do tenant anterior.
 */
export function useDashboardOverview(days: OverviewDays) {
  const { activeOrganization } = useOrganization();
  const organizationId = activeOrganization?.id ?? null;
  return useQuery({
    queryKey: ["dashboard", "overview", organizationId, days],
    queryFn: () => fetchOverview(days),
    enabled: organizationId !== null,
    staleTime: 60_000,
    // Ao trocar só o período, mantém os números anteriores enquanto carrega;
    // ao trocar de organização, nunca reaproveita dados do outro tenant.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === organizationId ? previous : undefined,
  });
}
