"use client";

import { KeyRound, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/contexts/auth";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { AuthAlert, AuthInput, AuthSubmit } from "./auth-fields";

/**
 * Segunda etapa do login: código de 6 dígitos do app autenticador ou um
 * código de recuperação. O desafio fica num cookie HttpOnly do BFF.
 */
export function MfaChallenge({ onCancel }: { onCancel: () => void }) {
  const { completeMfaLogin } = useAuth();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [recovery]);

  async function submit(value: string) {
    setSubmitting(true);
    setError(null);
    try {
      await completeMfaLogin(value);
    } catch (caught) {
      const message = getPublicErrorMessage(caught, "Código inválido ou expirado.");
      setError(message);
      setCode("");
      setSubmitting(false);
      if (message.includes("expirou")) onCancel();
    }
  }

  function onChange(value: string) {
    const next = recovery ? value.toUpperCase().slice(0, 11) : value.replace(/\D/g, "").slice(0, 6);
    setCode(next);
    // Seis dígitos completos: envia sem precisar clicar.
    if (!recovery && next.length === 6 && !submitting) void submit(next);
  }

  return (
    <form
      noValidate
      className="grid gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (code) void submit(code);
      }}
    >
      <div className="flex items-start gap-3 rounded-[14px] border border-border bg-card px-4 py-3.5 text-[13.5px]">
        <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <p className="text-muted-foreground">
          {recovery
            ? "Digite um dos códigos de recuperação que você guardou ao ativar a verificação. Cada código vale uma vez."
            : "Abra o app autenticador (Google Authenticator, Microsoft Authenticator, 1Password…) e digite o código de 6 dígitos do Elo."}
        </p>
      </div>
      {error && <AuthAlert key={error}>{error}</AuthAlert>}
      <AuthInput
        ref={inputRef}
        id="mfa-code"
        label={recovery ? "Código de recuperação" : "Código de verificação"}
        icon={KeyRound}
        value={code}
        onChange={(event) => onChange(event.target.value)}
        inputMode={recovery ? "text" : "numeric"}
        autoComplete="one-time-code"
        placeholder={recovery ? "XXXXX-XXXXX" : "000000"}
        className="font-mono tracking-[0.3em]"
        aria-describedby="mfa-hint"
      />
      <AuthSubmit loading={submitting} disabled={!code}>
        Verificar e entrar
      </AuthSubmit>
      <div id="mfa-hint" className="flex flex-wrap justify-between gap-2 text-[13px]">
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={() => {
            setRecovery((current) => !current);
            setCode("");
            setError(null);
          }}
        >
          {recovery ? "Usar o app autenticador" : "Usar um código de recuperação"}
        </button>
        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onCancel}>
          Voltar
        </button>
      </div>
    </form>
  );
}
