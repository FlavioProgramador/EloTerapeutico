"use client";

import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

interface Provider {
  id: "google" | "microsoft";
  name: string;
}

/** Mensagens para os códigos que o BFF põe em ?erro= depois do provedor. */
export const OAUTH_ERRORS: Record<string, string> = {
  cancelado: "O login com o provedor foi cancelado.",
  invalid_flow: "O login expirou ou foi interrompido. Tente de novo.",
  provider_error: "Não foi possível confirmar sua conta no provedor. Tente de novo.",
  provider_unavailable: "Este provedor de login não está disponível.",
  email_not_verified: "Sua conta no provedor não tem um e-mail confirmado. Use e-mail e senha.",
  account_unavailable: "Não foi possível entrar com esta conta.",
  invalid_pending: "O pedido expirou. Entre com o provedor de novo.",
  already_linked: "Esta conta do Elo já está conectada a outro login deste provedor.",
};

export function oauthErrorMessage(code: string | null) {
  return code ? (OAUTH_ERRORS[code] ?? OAUTH_ERRORS.provider_error) : null;
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] shrink-0">
      <path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.39a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.75 2.98-4.32 2.98-7.33Z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.23-2.5c-.9.6-2.04.95-3.39.95-2.6 0-4.8-1.76-5.6-4.12H3.07v2.58A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.07a10 10 0 0 0 0 8.96L6.4 13.9Z" />
      <path fill="#EA4335" d="M12 5.98c1.47 0 2.78.5 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.52L6.4 10.1C7.2 7.74 9.4 5.98 12 5.98Z" />
    </svg>
  );
}

function MicrosoftLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] shrink-0">
      <path fill="#F25022" d="M3 3h8.5v8.5H3z" />
      <path fill="#7FBA00" d="M12.5 3H21v8.5h-8.5z" />
      <path fill="#00A4EF" d="M3 12.5h8.5V21H3z" />
      <path fill="#FFB900" d="M12.5 12.5H21V21h-8.5z" />
    </svg>
  );
}

export const PROVIDER_LOGOS: Record<string, () => React.JSX.Element> = {
  google: GoogleLogo,
  microsoft: MicrosoftLogo,
};

export function useOAuthProviders() {
  return useQuery({
    queryKey: ["auth", "oauth-providers"],
    queryFn: () => axios.get<{ providers: Provider[] }>("/api/auth/oauth/providers").then((response) => response.data.providers),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * Botões "Entrar com Google/Microsoft". São links para o BFF, que leva ao
 * provedor; só aparecem os provedores configurados no backend.
 */
export function SocialLogin({
  origin,
  next,
  dividerLabel = "ou com e-mail",
}: {
  origin: "login" | "cadastro";
  next?: string;
  dividerLabel?: string;
}) {
  const providers = useOAuthProviders();
  const [going, setGoing] = useState<string | null>(null);
  const list = providers.data ?? [];

  if (providers.isLoading) {
    return <div aria-hidden="true" className="mb-5 h-[46px] animate-pulse rounded-[14px] bg-secondary" />;
  }
  if (!list.length) return null;

  return (
    <>
      <div className={cn("grid gap-2", list.length > 1 && "grid-cols-2")}>
        {list.map((provider) => {
          const Logo = PROVIDER_LOGOS[provider.id];
          const params = new URLSearchParams();
          if (origin === "cadastro") params.set("origem", "cadastro");
          if (next) params.set("next", next);
          const href = `/api/auth/oauth/${provider.id}/start${params.size ? `?${params}` : ""}`;
          const busy = going === provider.id;
          return (
            <a
              key={provider.id}
              href={href}
              onClick={() => setGoing(provider.id)}
              aria-busy={busy || undefined}
              className={cn(
                "relative inline-flex h-[46px] items-center justify-center gap-2.5 rounded-[14px] border border-border bg-card text-sm font-medium transition-[transform,border-color,box-shadow] hover:-translate-y-px hover:border-border-strong hover:shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] active:translate-y-0",
                going && !busy && "pointer-events-none opacity-60",
                busy && "pointer-events-none",
              )}
            >
              {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : Logo ? <Logo /> : null}
              <span>
                <span className="sr-only">{origin === "cadastro" ? "Criar conta com " : "Entrar com "}</span>
                {provider.name}
              </span>
            </a>
          );
        })}
      </div>
      <div className="my-5 flex items-center gap-3 font-mono text-xs lowercase text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        {dividerLabel}
      </div>
    </>
  );
}
