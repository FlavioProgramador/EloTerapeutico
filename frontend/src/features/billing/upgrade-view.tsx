"use client";

import Link from "next/link";
import { Loader2, ShieldCheck } from "lucide-react";

import { restrictionTitle, type PlanFeature } from "./plan-access";
import { usePlanAccess } from "./use-plan-access";

const primaryLink =
  "rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-sm hover:opacity-90";
const secondaryLink = "rounded-xl border border-border px-5 py-2.5 text-sm font-bold text-foreground hover:bg-muted";

/** Destino de todo bloqueio por plano: diz o que falta e quem pode resolver. */
export function UpgradeView({ feature }: { feature: PlanFeature | null }) {
  const { data, isLoading } = usePlanAccess();
  // Sem resposta da API, mostra os planos: a contratação confere de novo.
  const canChangePlan = data?.can_change_plan !== false;

  return (
    <section className="mx-auto flex min-h-[520px] max-w-3xl items-center justify-center px-4 py-12">
      <div className="rounded-3xl border border-border bg-card p-8 text-center shadow-sm">
        <ShieldCheck className="mx-auto h-10 w-10 text-primary" aria-hidden="true" />
        <h1 className="mt-5 text-3xl font-bold text-foreground">
          {restrictionTitle({ code: "PLAN_FEATURE_REQUIRED", feature })}
        </h1>
        {isLoading ? (
          <p role="status" className="mt-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Conferindo seu plano...
          </p>
        ) : (
          <>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
              {canChangePlan
                ? "Compare os planos e escolha o que atende a clínica. O plano atual continua valendo até a confirmação da nova contratação, e nenhum dado é apagado."
                : "Quem muda o plano é a pessoa responsável pela assinatura da clínica. Fale com ela para liberar. Nenhum dado é apagado."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {canChangePlan && (
                <>
                  <Link href="/planos" className={primaryLink}>
                    Ver planos
                  </Link>
                  <Link href="/dashboard/assinatura" className={secondaryLink}>
                    Ver assinatura
                  </Link>
                </>
              )}
              <Link href="/dashboard" className={canChangePlan ? secondaryLink : primaryLink}>
                Voltar ao painel
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
