"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";

import { FieldHint, FieldLabel, fieldControlClass } from "@/components/ui/form-kit";
import { authService } from "@/features/auth/services/auth.service";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<Record<"full_name" | "email" | "password" | "password_confirm" | "terms", string>>;

function firstMessage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

/**
 * Cadastro de quem foi convidado para uma equipe: nome, e-mail e senha.
 * Sem CRP nem plano: a conta entra direto na equipe e usa a assinatura dela.
 */
export function InviteSignupForm({
  token,
  emailMasked,
  onCancel,
}: {
  token: string;
  emailMasked?: string;
  onCancel: () => void;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    if (fullName.trim().length < 3) next.full_name = "Informe seu nome completo.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = "Informe o e-mail que recebeu o convite.";
    if (password.length < 8) next.password = "Use pelo menos 8 caracteres.";
    if (passwordConfirm !== password) next.password_confirm = "As senhas não conferem.";
    if (!accepted) next.terms = "Aceite os termos para continuar.";
    return next;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    try {
      await authService.register({
        invitation_token: token,
        email: email.trim(),
        full_name: fullName.trim(),
        password,
        password_confirm: passwordConfirm,
        terms_accepted: true,
        privacy_accepted: true,
      });
      // Recarrega para a sessão nova (cookies do BFF) valer em todo o app.
      window.location.assign("/dashboard");
    } catch (error: unknown) {
      const data = (error as { response?: { data?: Record<string, unknown> } })?.response?.data ?? {};
      const fieldErrors: FieldErrors = {
        full_name: firstMessage(data.full_name),
        email: firstMessage(data.email),
        password: firstMessage(data.password),
        password_confirm: firstMessage(data.password_confirm),
      };
      setErrors(Object.fromEntries(Object.entries(fieldErrors).filter(([, v]) => v)) as FieldErrors);
      setFormError(
        firstMessage(data.invitation_token) ??
          (Object.values(fieldErrors).some(Boolean)
            ? ""
            : getPublicErrorMessage(error, "Não foi possível criar a conta agora. Tente de novo.")),
      );
      setSubmitting(false);
    }
  }

  const describedBy = (key: keyof FieldErrors) => (errors[key] ? `invite-${key}-error` : undefined);

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 text-left">
      <div className="grid gap-1.5">
        <FieldLabel htmlFor="invite-name" required>
          Seu nome
        </FieldLabel>
        <input
          id="invite-name"
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          aria-invalid={Boolean(errors.full_name)}
          aria-describedby={describedBy("full_name")}
          className={fieldControlClass}
          placeholder="Como você quer aparecer para a equipe"
        />
        {errors.full_name && (
          <FieldHint id="invite-full_name-error" tone="error">
            {errors.full_name}
          </FieldHint>
        )}
      </div>

      <div className="grid gap-1.5">
        <FieldLabel htmlFor="invite-email" required>
          E-mail convidado
        </FieldLabel>
        <input
          id="invite-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={describedBy("email") ?? "invite-email-hint"}
          className={fieldControlClass}
          placeholder="voce@exemplo.com"
        />
        {errors.email ? (
          <FieldHint id="invite-email-error" tone="error">
            {errors.email}
          </FieldHint>
        ) : (
          <FieldHint id="invite-email-hint">
            O mesmo e-mail que recebeu o convite{emailMasked ? ` (${emailMasked})` : ""}.
          </FieldHint>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <FieldLabel htmlFor="invite-password" required>
            Senha
          </FieldLabel>
          <div className="relative">
            <input
              id="invite-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={describedBy("password")}
              className={cn(fieldControlClass, "pr-10")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {errors.password && (
            <FieldHint id="invite-password-error" tone="error">
              {errors.password}
            </FieldHint>
          )}
        </div>
        <div className="grid gap-1.5">
          <FieldLabel htmlFor="invite-password-confirm" required>
            Confirme a senha
          </FieldLabel>
          <input
            id="invite-password-confirm"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={passwordConfirm}
            onChange={(e) => setPasswordConfirm(e.target.value)}
            aria-invalid={Boolean(errors.password_confirm)}
            aria-describedby={describedBy("password_confirm")}
            className={fieldControlClass}
          />
          {errors.password_confirm && (
            <FieldHint id="invite-password_confirm-error" tone="error">
              {errors.password_confirm}
            </FieldHint>
          )}
        </div>
      </div>

      <div className="grid gap-1.5">
        <label className="flex items-start gap-2.5 text-[13px] text-muted-foreground">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            aria-describedby={describedBy("terms")}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
          />
          <span>
            Li e aceito os{" "}
            <Link href="/termos-de-uso" target="_blank" className="font-medium text-primary hover:underline">
              Termos de Uso
            </Link>{" "}
            e a{" "}
            <Link href="/politica-de-privacidade" target="_blank" className="font-medium text-primary hover:underline">
              Política de Privacidade
            </Link>
            .
          </span>
        </label>
        {errors.terms && (
          <FieldHint id="invite-terms-error" tone="error">
            {errors.terms}
          </FieldHint>
        )}
      </div>

      {formError && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        Criar conta e entrar na equipe
        {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="text-center text-[13.5px] text-muted-foreground hover:text-foreground"
      >
        Já tenho conta: voltar para entrar
      </button>
    </form>
  );
}
