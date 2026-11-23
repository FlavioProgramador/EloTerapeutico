"use client";

import axios from "axios";
import { CheckCircle2, Loader2, MailWarning } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { AuthHeading, AuthShell } from "@/features/auth/components/auth-shell";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

const FALLBACK = "O link de confirmação é inválido ou expirou. Peça um novo no sistema.";

function ConfirmEmail() {
  const token = useSearchParams().get("token") || "";
  const [state, setState] = useState<"loading" | "done" | "error">(token ? "loading" : "error");
  const [message, setMessage] = useState(FALLBACK);

  useEffect(() => {
    if (!token) return;
    let active = true;
    // Rota pública do backend; o token só confirma o e-mail, não abre sessão.
    // Confirmar duas vezes não tem efeito colateral, então não há trava de execução única.
    axios
      .post("/api/backend/auth/email/confirm", { token })
      .then(() => active && setState("done"))
      .catch((error: unknown) => {
        if (!active) return;
        setMessage(getPublicErrorMessage(error, FALLBACK));
        setState("error");
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <AuthShell active="login">
      <AuthHeading title="Confirmação de" accent="e-mail" />
      {state === "loading" ? (
        <p role="status" className="flex items-center gap-3 rounded-[14px] border border-border bg-card px-4 py-4 text-sm">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-primary" />
          Confirmando…
        </p>
      ) : state === "done" ? (
        <div role="status" className="grid gap-4 rounded-[14px] border border-border bg-card px-5 py-5">
          <p className="flex items-center gap-2.5 text-[15px] font-medium text-success">
            <CheckCircle2 aria-hidden="true" className="h-5 w-5" />
            E-mail confirmado.
          </p>
          <Link href="/dashboard" className="inline-flex h-11 items-center justify-center rounded-full bg-foreground text-sm font-medium text-background hover:opacity-90">
            Ir para o sistema
          </Link>
        </div>
      ) : (
        <div role="alert" className="grid gap-4 rounded-[14px] border border-border bg-card px-5 py-5">
          <p className="flex items-start gap-2.5 text-sm text-danger">
            <MailWarning aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {message}
          </p>
          <Link href="/login" className="text-sm font-medium text-primary hover:underline">
            Entrar para pedir um novo link
          </Link>
        </div>
      )}
    </AuthShell>
  );
}

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={null}>
      <ConfirmEmail />
    </Suspense>
  );
}
