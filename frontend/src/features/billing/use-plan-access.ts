"use client";

import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/contexts/auth";
import { getStoredOrganizationId } from "@/features/organizations/storage";
import { api } from "@/lib/api";

import type { PlanFeature } from "./plan-access";

interface PlanAccess {
  features: Partial<Record<PlanFeature, boolean>>;
  can_change_plan: boolean;
}

/** O que o plano da clínica ativa inclui, seja qual for a pessoa da equipe. */
export function usePlanAccess() {
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["billing", "plan-access", getStoredOrganizationId()],
    queryFn: async () => (await api.get<PlanAccess>("billing/entitlement/")).data,
    enabled: isAuthenticated,
    retry: false,
    staleTime: 60_000,
  });
}
