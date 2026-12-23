"use client";

import { Inter_Tight } from "next/font/google";
import { useSyncExternalStore } from "react";

import { focusOnMount, RetryButton } from "@/components/page-fallback/error-fallback";
import { ActionLink, FullPageFrame, PageMessage } from "@/components/page-fallback/page-message";
import { resolveStoredTheme, type ScreenTheme } from "@/components/page-fallback/stored-theme";
import "./globals.css";
import "./orange-theme.css";
import "./legacy-typography.css";

// Mesma configuração do layout raiz, que esta tela substitui.
const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-ui",
  weight: ["400", "500", "600", "700"],
});

const neverChanges = () => () => {};

function readTheme(): ScreenTheme {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  try {
    return resolveStoredTheme(localStorage.getItem("theme"), prefersDark);
  } catch {
    // Armazenamento bloqueado pelo navegador.
    return resolveStoredTheme(null, prefersDark);
  }
}

/**
 * Última barreira: falha no layout raiz ou nos providers. Fica fora do roteador
 * e dos providers, então recarrega a página inteira (o `retry` do Next aqui só
 * redesenharia, sem buscar de novo) e lê o tema por conta própria.
 */
export default function GlobalError() {
  const theme = useSyncExternalStore(neverChanges, readTheme, () => "dark" as const);

  return (
    <html lang="pt-BR" className={`${interTight.variable} ${theme} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <title>Não foi possível abrir | Elo Terapêutico</title>
        <FullPageFrame>
          <PageMessage
            role="alert"
            headingRef={focusOnMount}
            title="O Elo não abriu como deveria"
            description="Tivemos um problema ao carregar o sistema. Tente de novo; se continuar, espere alguns minutos e volte."
            actions={
              <>
                <RetryButton onRetry={() => window.location.reload()} />
                <ActionLink href="/" variant="secondary">
                  Ir para o início
                </ActionLink>
              </>
            }
          />
        </FullPageFrame>
      </body>
    </html>
  );
}
