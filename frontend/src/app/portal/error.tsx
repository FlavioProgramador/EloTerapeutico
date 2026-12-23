"use client";

import { ErrorFallback } from "@/components/page-fallback/error-fallback";
import { PortalShell } from "@/features/patient-portal/portal-shell";

/** Falha em uma página do portal do paciente, dentro da moldura do portal. */
export default function PortalError({ retry }: { retry: () => void }) {
  return (
    <PortalShell>
      <div className="grid place-items-center rounded-2xl border border-border bg-card px-6 shadow-xl sm:px-10">
        <ErrorFallback
          area="portal"
          title="Não conseguimos abrir esta página"
          description="Costuma ser passageiro: tente de novo em instantes. Se continuar assim, avise a clínica que acompanha você."
          retry={retry}
        />
      </div>
    </PortalShell>
  );
}
