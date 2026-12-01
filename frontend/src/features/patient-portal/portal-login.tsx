"use client";

import { useState } from "react";
import { Loader2, Mail, MailCheck } from "lucide-react";

import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { PortalShell } from "./portal-shell";

/** Entrada do portal: o paciente informa o e-mail e recebe um link de acesso. */
export function PortalLogin({ notice }: { notice?: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState("sending");
    setError("");
    try {
      const response = await fetch("/api/portal/request-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (response.status === 429 || response.status === 403) {
        throw new Error("Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.");
      }
      if (!response.ok) throw new Error("Não foi possível enviar agora. Tente de novo em instantes.");
      setState("sent");
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : "Não foi possível enviar agora.");
    }
  }

  return (
    <PortalShell>
      <section className="rounded-2xl border border-border bg-card p-6 shadow-xl sm:p-10">
        {state === "sent" ? (
          <div className="grid gap-3 text-center" role="status">
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-success-soft text-success">
              <MailCheck className="h-6 w-6" aria-hidden="true" />
            </span>
            <h1 className="text-xl font-semibold tracking-tight">Confira seu e-mail</h1>
            <p className="text-sm text-muted-foreground">
              Se <strong className="font-medium text-foreground">{email}</strong> estiver no cadastro da clínica, chega em
              instantes um link de acesso. Ele vale por 20 minutos e funciona uma vez.
            </p>
            <button
              type="button"
              onClick={() => setState("idle")}
              className="mx-auto mt-2 text-sm font-medium text-primary hover:underline"
            >
              Usar outro e-mail
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Entrar no seu espaço</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Veja suas próximas sessões, pague cobranças, responda formulários e baixe documentos. Sem senha: mandamos
                um link para o e-mail que a clínica tem no seu cadastro.
              </p>
            </div>
            {notice ? (
              <p role="status" className="rounded-xl bg-info-soft px-3.5 py-2.5 text-[13px] text-info">
                {notice}
              </p>
            ) : null}
            <label className="text-sm font-medium">
              E-mail
              <input
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={cn("mt-1.5", fieldControlClass)}
              />
            </label>
            {error ? (
              <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={state === "sending"}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
            >
              {state === "sending" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Mail className="h-4 w-4" aria-hidden="true" />
              )}
              Receber link de acesso
            </button>
          </form>
        )}
      </section>
    </PortalShell>
  );
}
