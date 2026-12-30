"use client";

import Link from "next/link";
import { KeyRound, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { CenteredState, LiaAvatar } from "./lia-ui";

/** Mostra a conversa só quando a Lia está ativa e liberada; senão, explica o motivo. */
export function AccessGate({ ws, children }: { ws: LiaWorkspaceController; children: React.ReactNode }) {
  const { status } = ws;

  return status.isLoading ? (
    <div className="flex flex-1 flex-col items-center justify-center gap-5">
      <LiaAvatar className="size-20" thinking />
      <div className="h-10 w-80 max-w-full animate-pulse rounded-2xl bg-secondary" />
      <div className="h-28 w-full animate-pulse rounded-[22px] bg-secondary" />
    </div>
  ) : status.isError || !status.data ? (
    <CenteredState
      title="Não foi possível abrir a Lia"
      description="Verifique a conexão e tente de novo."
      action={
        <Button onClick={() => status.refetch()}>Tentar de novo</Button>
      }
    />
  ) : !status.data.configured ? (
    <CenteredState
      icon={<KeyRound className="h-4 w-4" />}
      title="A Lia ainda não foi ativada"
      description="Ela precisa de uma chave de um serviço de IA (há opções gratuitas, como OpenRouter, Groq e Google Gemini). Quem administra o sistema configura isso no servidor."
    />
  ) : status.data.role_allowed === false ? (
    <CenteredState
      icon={<Lock className="h-4 w-4" />}
      title="Seu papel não inclui a Lia"
      description="Nesta clínica, a Lia é usada por quem atende. Se precisar, fale com a pessoa proprietária."
    />
  ) : !status.data.allowed ? (
    <CenteredState
      icon={<Lock className="h-4 w-4" />}
      title="A Lia faz parte dos planos com IA"
      description="Mude de plano para usar a assistente de escrita no seu consultório."
      action={
        <Link
          href="/planos"
          className="inline-flex h-10 items-center rounded-full bg-foreground px-5 text-sm font-medium text-background hover:opacity-90"
        >
          Ver planos
        </Link>
      }
    />
  ) : (
    <>{children}</>
  );
}
