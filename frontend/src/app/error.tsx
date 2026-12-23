"use client";

import { ErrorFallback } from "@/components/page-fallback/error-fallback";
import { FullPageFrame } from "@/components/page-fallback/page-message";

/** Falha em qualquer página sem tela de erro própria, ou no layout do painel. */
export default function RootError({ retry }: { retry: () => void }) {
  return (
    <FullPageFrame>
      <ErrorFallback
        area="site"
        title={
          <>
            Esta página <em className="font-serif font-normal text-primary">não abriu</em>
          </>
        }
        description="Tivemos um problema ao montar a página. Costuma ser passageiro: tente de novo em instantes."
        retry={retry}
      />
    </FullPageFrame>
  );
}
