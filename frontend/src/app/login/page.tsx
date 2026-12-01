"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { useAuth } from "@/contexts/auth";
import { AuthAlert, AuthInput, AuthSubmit, PasswordInput } from "@/features/auth/components/auth-fields";
import { AuthHeading, AuthShell } from "@/features/auth/components/auth-shell";
import { discardPendingIdentity, LinkAccount, usePendingIdentity } from "@/features/auth/components/link-account";
import { MfaChallenge } from "@/features/auth/components/mfa-challenge";
import { oauthErrorMessage, SocialLogin } from "@/features/auth/components/social-login";
import { loginSchema, type LoginFormData } from "@/features/auth/schemas/auth.schemas";
import { safeInternalPath } from "@/lib/auth-flow";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

/** Mantém plano escolhido e destino entre Entrar e Criar conta. */
function carriedParams(params: URLSearchParams) {
  const carried = new URLSearchParams();
  for (const key of ["plan", "price", "next"]) {
    const value = params.get(key);
    if (value) carried.set(key, value);
  }
  return carried.size ? `?${carried}` : "";
}

function SocialEntry() {
  const { completeExternalLogin } = useAuth();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    completeExternalLogin().catch(() => setFailed(true));
  }, [completeExternalLogin]);

  if (failed) return <AuthAlert>Não foi possível concluir o login. Tente de novo.</AuthAlert>;
  return (
    <div role="status" className="flex items-center gap-3 rounded-[14px] border border-border bg-card px-4 py-4 text-[14px]">
      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-primary" />
      Entrando na sua conta…
    </div>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { login, completeExternalLogin } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  // Segunda etapa: depois da senha (estado) ou ao voltar do Google/Microsoft (?verificar=1).
  const [askCode, setAskCode] = useState(params.get("verificar") === "1");
  const linkProvider = params.get("conectar");
  const pending = usePendingIdentity(Boolean(linkProvider));
  const oauthError = oauthErrorMessage(params.get("erro"));
  const carried = carriedParams(new URLSearchParams(params.toString()));
  const next = safeInternalPath(params.get("next"), "");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({ resolver: zodResolver(loginSchema), mode: "onBlur" });

  const onSubmit = async (data: LoginFormData) => {
    setFormError(null);
    try {
      const result = await login({ email: data.email, password: data.password });
      if (result === "mfa") setAskCode(true);
    } catch (error: unknown) {
      setFormError(getPublicErrorMessage(error, "E-mail ou senha incorretos. Confira e tente de novo."));
    }
  };

  function backToLogin() {
    void discardPendingIdentity();
    router.replace(`/login${carried}`);
  }

  const entering = params.get("entrada") === "social";
  const linking = Boolean(linkProvider) && pending.data?.kind === "link" && !askCode;

  function leaveCodeStep() {
    setAskCode(false);
    router.replace(`/login${carried}`);
  }

  return (
    <AuthShell active="login" loginHref={`/login${carried}`} registerHref={`/register${carried}`}>
      <AuthHeading
        title={askCode ? "Confirme que" : linking ? "Conecte sua" : "Que bom ter você"}
        accent={askCode ? "é você" : linking ? "conta" : "de volta"}
        description={
          askCode
            ? "Sua conta tem verificação em duas etapas."
            : linking
              ? "Depois disso, você entra com um clique."
              : "Entre para ver sua agenda, seus pacientes e o que ficou pendente."
        }
      />

      {askCode ? (
        <MfaChallenge onCancel={leaveCodeStep} />
      ) : entering ? (
        <SocialEntry />
      ) : linkProvider && pending.isLoading ? (
        <div aria-hidden="true" className="h-40 animate-pulse rounded-[14px] bg-secondary" />
      ) : linking && pending.data ? (
        <LinkAccount
          identity={pending.data}
          onDone={completeExternalLogin}
          onMfa={() => setAskCode(true)}
          onCancel={backToLogin}
        />
      ) : (
        <>
          <SocialLogin origin="login" next={next || undefined} />
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-3.5">
            {(formError || oauthError || (linkProvider && pending.isError)) && (
              <AuthAlert key={formError ?? oauthError ?? "pending"}>
                {formError ?? oauthError ?? oauthErrorMessage("invalid_pending")}
              </AuthAlert>
            )}
            <AuthInput
              id="login-email"
              label="E-mail"
              icon={Mail}
              type="email"
              autoComplete="email"
              placeholder="voce@consultorio.com.br"
              error={errors.email?.message}
              {...register("email")}
            />
            <PasswordInput
              id="login-password"
              label="Senha"
              icon={Lock}
              autoComplete="current-password"
              placeholder="Sua senha"
              error={errors.password?.message}
              aside={
                <Link href="/forgot-password" className="text-[13px] font-medium text-primary hover:underline">
                  Esqueci minha senha
                </Link>
              }
              {...register("password")}
            />
            <AuthSubmit id="login-submit" loading={isSubmitting}>
              Entrar
              <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </AuthSubmit>
          </form>
        </>
      )}

      <p className="mt-6 flex items-center justify-center gap-2 text-center text-[12.5px] text-muted-foreground">
        <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        Conexão protegida. Sua sessão fica só neste navegador.
      </p>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
