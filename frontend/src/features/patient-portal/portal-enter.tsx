"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { PortalShell } from "./portal-shell";

/** Recebe o link do e-mail, troca por uma sessão (cookie httpOnly) e tira o token da URL. */
export function PortalEnter({ token }: { token: string }) {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState(token ? "" : "Link de acesso incompleto. Peça um novo.");

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    fetch("/api/portal/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (response.ok) {
          router.replace("/portal/inicio");
          return;
        }
        const data = (await response.json().catch(() => ({}))) as { detail?: string };
        setError(data.detail || "Este link de acesso expirou ou já foi usado. Peça um novo.");
      })
      .catch(() => setError("Não foi possível entrar agora. Tente de novo em instantes."));
  }, [router, token]);

  return (
    <PortalShell>
      <section className="rounded-2xl border border-border bg-card p-6 text-center shadow-xl sm:p-10">
        {error ? (
          <div className="grid gap-3">
            <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
              {error}
            </p>
            <Link href="/portal" className="text-sm font-medium text-primary hover:underline">
              Pedir um novo link
            </Link>
          </div>
        ) : (
          <p className="flex justify-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Entrando no seu espaço...
          </p>
        )}
      </section>
    </PortalShell>
  );
}
