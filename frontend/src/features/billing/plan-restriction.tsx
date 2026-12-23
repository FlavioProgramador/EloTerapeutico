"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";

import {
  featureSubject,
  moduleForPath,
  onPlanRestriction,
  restrictionTitle,
  upgradePath,
  type PlanFeature,
} from "./plan-access";
import { usePlanAccess } from "./use-plan-access";

const upgradeLinkClass =
  "inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:opacity-90";

/** Abre o convite para o upgrade quando a API recusa uma ação por causa do plano. */
export function PlanRestrictionListener() {
  const confirm = useConfirm();
  const router = useRouter();

  useEffect(
    () =>
      onPlanRestriction(async (restriction) => {
        const accepted = await confirm({
          title: restrictionTitle(restriction),
          description: restriction.message,
          confirmLabel: "Ver opções de plano",
          cancelLabel: "Agora não",
        });
        if (accepted) router.push(upgradePath(restriction.feature));
      }),
    [confirm, router],
  );
  return null;
}

/** Aviso no topo do módulo que o plano não inclui: dá para ver e baixar, não para mudar. */
export function PlanReadOnlyNotice() {
  const feature = moduleForPath(usePathname());
  const { data } = usePlanAccess();
  if (!feature || data?.features[feature] !== false) return null;

  return (
    <div
      role="status"
      className="mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-2.5 text-sm text-foreground md:mx-8"
    >
      <span className="flex min-w-0 flex-1 basis-64 items-center gap-2">
        <LockKeyhole className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        {featureSubject(feature)} está em modo de leitura: o plano atual permite ver e baixar o que já existe, sem
        criar, editar ou excluir.
      </span>
      <Link href={upgradePath(feature)} className="shrink-0 font-semibold text-primary hover:underline">
        Ver opções de plano
      </Link>
    </div>
  );
}

/** Mostra o módulo só quando o plano inclui; sem resposta da API, deixa a API decidir. */
export function PlanFeatureGate({ feature, children }: { feature: PlanFeature; children: React.ReactNode }) {
  const { data, isLoading } = usePlanAccess();
  if (isLoading) {
    return (
      <div role="status" aria-label="Carregando" className="h-40 animate-pulse rounded-2xl border border-border bg-card" />
    );
  }
  if (data?.features[feature] !== false) return children;

  return (
    <div className="mx-auto max-w-[1400px] rounded-2xl border border-border bg-card">
      <EmptyState
        icon={<LockKeyhole />}
        title={restrictionTitle({ code: "PLAN_FEATURE_REQUIRED", feature })}
        description="Os dados da clínica continuam guardados e o resumo da página inicial segue disponível."
        action={
          <Link href={upgradePath(feature)} className={upgradeLinkClass}>
            Ver opções de plano
          </Link>
        }
      />
    </div>
  );
}
