"use client";

import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { Lock } from "lucide-react";
import { useState } from "react";

import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { AuthAlert, AuthSubmit, PasswordInput } from "./auth-fields";
import { PROVIDER_LOGOS } from "./social-login";

export interface PendingIdentity {
  kind: "link" | "signup";
  provider: string;
  provider_name: string;
  email: string;
  full_name: string;
}

/** Identidade do Google/Microsoft guardada pelo BFF em cookie HttpOnly. */
export function usePendingIdentity(enabled: boolean) {
  return useQuery({
    queryKey: ["auth", "oauth-pending"],
    queryFn: () => axios.get<PendingIdentity>("/api/auth/oauth/pending").then((response) => response.data),
    enabled,
    retry: false,
    staleTime: Infinity,
  });
}

export async function discardPendingIdentity() {
  await axios.delete("/api/auth/oauth/pending").catch(() => undefined);
}

/** Faixa "Conectado com Google · e-mail", com opção de trocar de conta. */
export function ConnectedAs({ identity, onSwitch }: { identity: PendingIdentity; onSwitch: () => void }) {
  const Logo = PROVIDER_LOGOS[identity.provider];
  return (
    <div className="flex items-center gap-2.5 rounded-[14px] bg-success-soft px-3 py-2.5 text-[13.5px] text-success">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-card">{Logo ? <Logo /> : null}</span>
      <span className="min-w-0 truncate">
        Conectado com <b className="font-medium">{identity.provider_name}</b> · {identity.email}
      </span>
      <button type="button" onClick={onSwitch} className="ml-auto shrink-0 text-[13px] underline underline-offset-2">
        Trocar
      </button>
    </div>
  );
}

/**
 * O e-mail do provedor já tem conta no Elo: pedimos a senha uma vez antes de
 * conectar, para que ninguém assuma uma conta só por ter um e-mail parecido.
 */
export function LinkAccount({
  identity,
  onDone,
  onMfa,
  onCancel,
}: {
  identity: PendingIdentity;
  onDone: () => Promise<void>;
  onMfa: () => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!password) {
      setError("Digite sua senha do Elo.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await axios.post<{ mfa_required?: boolean }>(
        "/api/auth/oauth/link",
        { password },
        { withCredentials: true },
      );
      if (response.data?.mfa_required) {
        onMfa();
        return;
      }
      await onDone();
    } catch (caught) {
      setError(getPublicErrorMessage(caught, "E-mail ou senha incorretos."));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-3.5">
      <ConnectedAs identity={identity} onSwitch={onCancel} />
      <p className="text-[13.5px] text-muted-foreground">
        Este e-mail já tem uma conta no Elo. Confirme a senha uma vez para entrar também com {identity.provider_name}.
      </p>
      {error && <AuthAlert key={error}>{error}</AuthAlert>}
      <input type="email" autoComplete="username" value={identity.email} readOnly hidden />
      <PasswordInput
        id="link-password"
        label="Senha do Elo"
        icon={Lock}
        autoComplete="current-password"
        placeholder="Sua senha"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        error={undefined}
        aside={
          <a href="/forgot-password" className="text-[13px] font-medium text-primary hover:underline">
            Esqueci minha senha
          </a>
        }
      />
      <AuthSubmit loading={submitting}>Conectar e entrar</AuthSubmit>
    </form>
  );
}
