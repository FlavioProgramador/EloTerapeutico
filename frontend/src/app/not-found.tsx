import type { Metadata } from "next";
import { cookies } from "next/headers";

import { ActionLink, FullPageFrame, PageMessage } from "@/components/page-fallback/page-message";
import { AUTH_ACCESS_COOKIE, AUTH_REFRESH_COOKIE } from "@/lib/auth-constants";

export const metadata: Metadata = {
  title: "Página não encontrada | Elo Terapêutico",
};

export default async function NotFound() {
  // Só escolhe o link mais útil. Quem confirma a sessão é o backend.
  const store = await cookies();
  const hasSession = store.has(AUTH_ACCESS_COOKIE) || store.has(AUTH_REFRESH_COOKIE);

  return (
    <FullPageFrame>
      <PageMessage
        title={
          <>
            Não encontramos <em className="font-serif font-normal text-primary">esta página</em>
          </>
        }
        description="O endereço pode ter mudado ou estar incompleto. Confira o link ou siga por aqui."
        actions={
          hasSession ? (
            <>
              <ActionLink href="/dashboard">Voltar para o painel</ActionLink>
              <ActionLink href="/" variant="secondary">
                Ir para o site
              </ActionLink>
            </>
          ) : (
            <>
              <ActionLink href="/">Ir para o início</ActionLink>
              <ActionLink href="/login" variant="secondary">
                Entrar na conta
              </ActionLink>
            </>
          )
        }
      />
    </FullPageFrame>
  );
}
