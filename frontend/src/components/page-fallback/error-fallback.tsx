"use client";

import { RotateCcw } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { exitFor, type FallbackArea } from "./exits";
import { ActionLink, PageMessage } from "./page-message";

/** A tela troca sozinha; levar o foco ao título situa quem usa teclado ou leitor de tela. */
export function focusOnMount(node: HTMLElement | null) {
  node?.focus({ preventScroll: true });
}

export function RetryButton({ onRetry, pending }: { onRetry: () => void; pending?: boolean }) {
  return (
    <Button
      onClick={onRetry}
      isLoading={pending}
      // Durante a espera o Button troca o texto pelo ícone; o nome acessível fica.
      aria-label="Tentar de novo"
      leftIcon={<RotateCcw aria-hidden="true" className="h-4 w-4" />}
      className="h-11 px-5"
    >
      Tentar de novo
    </Button>
  );
}

/**
 * Conteúdo das telas de falha de cada área. Não recebe o erro, de propósito: a
 * mensagem interna pode citar dados do paciente e não deve chegar à tela.
 */
export function ErrorFallback({
  area,
  title,
  description,
  retry,
}: {
  area: FallbackArea;
  title: ReactNode;
  description: string;
  /** `retry` do Next: busca e desenha o trecho de novo. */
  retry: () => void;
}) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const failedSearch = useRef(search);
  const [pending, startTransition] = useTransition();

  // O Next só limpa a falha quando o caminho muda. Entre Relatórios e Visão geral
  // (/dashboard com e sem ?view) só a busca muda, e a tela de erro ficaria presa.
  useEffect(() => {
    if (failedSearch.current === search) return;
    failedSearch.current = search;
    retry();
  }, [retry, search]);

  const exit = exitFor(area, search ? `${pathname}?${search}` : pathname);

  return (
    <PageMessage
      role="alert"
      headingRef={focusOnMount}
      title={title}
      description={description}
      actions={
        <>
          <RetryButton onRetry={() => startTransition(retry)} pending={pending} />
          <ActionLink href={exit.href} variant="secondary">
            {exit.label}
          </ActionLink>
        </>
      }
    />
  );
}
