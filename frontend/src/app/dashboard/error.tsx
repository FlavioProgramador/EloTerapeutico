"use client";

import { ErrorFallback } from "@/components/page-fallback/error-fallback";

/** Falha no conteúdo de uma tela do painel; o layout mantém o menu e o topo. */
export default function DashboardError({ retry }: { retry: () => void }) {
  return (
    <div className="grid min-h-full place-items-center">
      <ErrorFallback
        area="dashboard"
        title="Não conseguimos mostrar esta tela"
        description="O problema foi só aqui: o menu continua funcionando e o que você já salvou está guardado. Tente de novo ou siga por outra parte do sistema."
        retry={retry}
      />
    </div>
  );
}
