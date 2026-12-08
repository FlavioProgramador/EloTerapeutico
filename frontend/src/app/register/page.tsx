"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, BadgeCheck, CheckCircle2, ChevronLeft, IdCard, Lock, Mail, Phone, Sparkles, User } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { AuthAlert, AuthInput, AuthSubmit, PasswordInput } from "@/features/auth/components/auth-fields";
import { AuthHeading, AuthShell } from "@/features/auth/components/auth-shell";
import { ConnectedAs, discardPendingIdentity, usePendingIdentity } from "@/features/auth/components/link-account";
import { oauthErrorMessage, SocialLogin } from "@/features/auth/components/social-login";
import {
  registerAccountSchema,
  registerPracticeSchema,
  type RegisterAccountData,
  type RegisterPracticeData,
} from "@/features/auth/schemas/auth.schemas";
import { authService } from "@/features/auth/services/auth.service";
import { listPlans } from "@/features/billing/api";
import { sendSiteEvent } from "@/features/landing/components/site-metrics";
import type { Plan, PlanPrice } from "@/features/billing/types";
import { safeInternalPath } from "@/lib/auth-flow";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

type AccessMode = "TRIAL" | "PAID";
type BillingCycle = "MONTHLY" | "YEARLY";
type PaymentMode = "RECURRING" | "ONE_TIME" | "INSTALLMENT";

interface RegistrationSelection {
  plan: string;
  price: string;
  accessMode: AccessMode;
  billingCycle?: BillingCycle;
  paymentMode?: PaymentMode;
}

function selectionFromParams(params: URLSearchParams): RegistrationSelection {
  const billingCycle = (params.get("billing_cycle") || params.get("interval") || "").toUpperCase();
  const paymentMode = (params.get("payment_mode") || "").toUpperCase();
  return {
    plan: params.get("plan") || params.get("plan_slug") || "",
    price: params.get("price") || params.get("plan_price_slug") || params.get("plan_price_id") || "",
    accessMode: params.get("mode")?.toUpperCase() === "PAID" ? "PAID" : "TRIAL",
    billingCycle: billingCycle ? (billingCycle as BillingCycle) : undefined,
    paymentMode: paymentMode ? (paymentMode as PaymentMode) : undefined,
  };
}

function currency(value: string, currencyCode = "BRL") {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: currencyCode }).format(Number(value));
}

function findPrice(plans: Plan[], selection: RegistrationSelection): { plan?: Plan; price?: PlanPrice } {
  const selectedPlan =
    plans.find((plan) => plan.slug === selection.plan) ||
    plans.find((plan) => plan.prices.some((price) => String(price.id) === selection.price || price.slug === selection.price));
  if (!selectedPlan) return {};
  const selectedPrice =
    selectedPlan.prices.find((price) => String(price.id) === selection.price || price.slug === selection.price) ||
    selectedPlan.prices.find((price) => {
      const intervalMatches = !selection.billingCycle || price.billing_interval === selection.billingCycle;
      const modeMatches = !selection.paymentMode || price.billing_model === selection.paymentMode;
      return intervalMatches && modeMatches && price.available;
    }) ||
    selectedPlan.prices.find((price) => price.available);
  return { plan: selectedPlan, price: selectedPrice };
}

/** Resumo do plano escolhido na página de planos, no lugar dos cartões ilustrativos. */
function PlanSummary({ selected, loading, accessMode }: { selected: { plan?: Plan; price?: PlanPrice }; loading: boolean; accessMode: AccessMode }) {
  return (
    <div className="absolute inset-x-0 top-6 mx-auto w-[min(400px,100%)] rounded-[22px] border border-border bg-card/90 p-6 shadow-[0_24px_48px_-28px_rgba(60,30,10,0.45)] backdrop-blur-md motion-safe:animate-[auth-rise_0.8s_cubic-bezier(.2,.8,.2,1)_both]">
      <p className="text-[13px] text-muted-foreground">Plano escolhido</p>
      <h2 className="mt-1 text-xl font-medium tracking-[-0.02em]">{selected.plan?.name || "Elo Terapêutico"}</h2>
      {loading ? (
        <div className="mt-4 h-24 animate-pulse rounded-2xl bg-secondary" />
      ) : selected.plan && selected.price ? (
        <div className="mt-4 grid gap-3">
          <div className="grid grid-cols-2 gap-2.5 text-[13px]">
            <span className="rounded-[14px] bg-secondary px-3 py-2.5">
              <small className="block text-xs text-muted-foreground">Ciclo</small>
              {selected.price.billing_interval === "YEARLY" ? "Anual" : "Mensal"}
            </span>
            <span className="rounded-[14px] bg-secondary px-3 py-2.5">
              <small className="block text-xs text-muted-foreground">Modalidade</small>
              {selected.price.billing_model === "INSTALLMENT"
                ? "Parcelado"
                : selected.price.billing_model === "ONE_TIME"
                  ? "Pagamento único"
                  : "Recorrente"}
            </span>
          </div>
          <div className="rounded-[14px] bg-primary-soft px-4 py-3">
            <small className="block text-xs text-primary">Valor total</small>
            <b className="text-[28px] font-medium tracking-[-0.03em] text-primary">
              {currency(selected.price.total_amount, selected.price.currency)}
            </b>
            {selected.price.billing_model === "INSTALLMENT" && (
              <small className="block text-xs text-primary/80">Até {selected.price.max_installments} parcelas, conforme o checkout.</small>
            )}
          </div>
          {accessMode === "TRIAL" && (
            <p className="flex items-center gap-2 text-[13px] text-success">
              <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
              Período de avaliação incluído.
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-[13.5px] text-muted-foreground">Sua conta será criada e você poderá comparar os planos em seguida.</p>
      )}
      <Link href="/planos" className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
        Alterar ou escolher plano <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function Steps({ step }: { step: 1 | 2 }) {
  return (
    <ol aria-label="Etapas do cadastro" className="mb-[18px] flex items-center gap-2.5 text-[13px] text-muted-foreground">
      <li className={cn("inline-flex items-center gap-2", step === 1 && "text-foreground")} aria-current={step === 1 ? "step" : undefined}>
        <b
          className={cn(
            "grid size-6 place-items-center rounded-full border font-mono text-xs font-medium transition-colors",
            step === 1 ? "border-foreground bg-foreground text-background" : "border-transparent bg-success-soft text-success",
          )}
        >
          {step === 1 ? "1" : "✓"}
        </b>
        Sua conta
      </li>
      <li aria-hidden="true" className="relative h-0.5 flex-1 overflow-hidden rounded-full bg-border">
        <span className={cn("absolute inset-0 origin-left bg-foreground transition-transform duration-500", step === 2 ? "scale-x-100" : "scale-x-0")} />
      </li>
      <li className={cn("inline-flex items-center gap-2", step === 2 && "text-foreground")} aria-current={step === 2 ? "step" : undefined}>
        <b
          className={cn(
            "grid size-6 place-items-center rounded-full border font-mono text-xs font-medium",
            step === 2 ? "border-foreground bg-foreground text-background" : "border-border-strong",
          )}
        >
          2
        </b>
        Seu consultório
      </li>
    </ol>
  );
}

function Consent({ id, children, error, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="grid cursor-pointer grid-cols-[20px_1fr] items-start gap-2.5 text-[13.5px] text-foreground/80">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          className="mt-0.5 size-5 cursor-pointer rounded-md border-border-strong accent-foreground"
          {...props}
        />
        <span>{children}</span>
      </label>
      {error && <p className="pl-[30px] text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [account, setAccount] = useState<RegisterAccountData | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const socialProvider = searchParams.get("social");
  const pending = usePendingIdentity(Boolean(socialProvider));
  const identity = pending.data?.kind === "signup" ? pending.data : null;
  const step: 1 | 2 = identity || account ? 2 : 1;

  const selection = useMemo(() => selectionFromParams(new URLSearchParams(searchParams.toString())), [searchParams]);
  const selected = useMemo(() => findPrice(plans, selection), [plans, selection]);

  useEffect(() => {
    let active = true;
    void listPlans()
      .then((result) => active && setPlans(result))
      .catch(() => active && setPlans([]))
      .finally(() => active && setPlansLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const accountForm = useForm<RegisterAccountData>({ resolver: zodResolver(registerAccountSchema), mode: "onBlur" });
  const passwordValue = useWatch({ control: accountForm.control, name: "password" });
  const practiceForm = useForm<RegisterPracticeData>({
    resolver: zodResolver(registerPracticeSchema),
    defaultValues: { terms_accepted: false, privacy_accepted: false },
  });

  useEffect(() => {
    if (identity?.full_name && !practiceForm.getValues("full_name")) practiceForm.setValue("full_name", identity.full_name);
  }, [identity, practiceForm]);

  const planParams = new URLSearchParams();
  if (selection.plan) planParams.set("plan", selection.plan);
  if (selection.price) planParams.set("price", selection.price);
  const planQuery = planParams.size ? `?${planParams}` : "";
  // Depois do provedor, volta para cá com o mesmo plano.
  const registerPath = `/register${planQuery}`;

  function switchAccount() {
    void discardPendingIdentity();
    setAccount(null);
    router.replace(registerPath);
  }

  const onAccount = (data: RegisterAccountData) => {
    setFormError(null);
    setAccount(data);
  };

  const onPractice = async (data: RegisterPracticeData) => {
    setFormError(null);
    const fullName = (identity ? data.full_name : account?.full_name)?.trim() || identity?.full_name || "";
    if (identity && fullName.length < 3) {
      practiceForm.setError("full_name", { message: "Informe seu nome completo." });
      return;
    }
    try {
      const response = await authService.register({
        email: identity ? identity.email : account?.email || "",
        full_name: fullName,
        ...(identity
          ? { social: true }
          : { password: account?.password, password_confirm: account?.password }),
        phone: data.phone || "",
        role: "therapist",
        crp: data.crp || "",
        specialty: data.specialty || "",
        terms_accepted: data.terms_accepted,
        privacy_accepted: data.privacy_accepted,
        plan: selection.plan || undefined,
        plan_price_slug: selection.price || undefined,
        billing_cycle: selection.billingCycle,
        payment_mode: selection.paymentMode,
        access_mode: selection.accessMode,
      });
      sendSiteEvent("signup");
      toast.success("Conta criada", {
        description: selection.accessMode === "TRIAL" ? "Seu período de avaliação começou." : "Continue para concluir a assinatura.",
      });
      router.replace(safeInternalPath(response.next, selection.plan ? "/onboarding" : "/planos"));
    } catch (error: unknown) {
      setFormError(getPublicErrorMessage(error, "Revise os dados informados e tente de novo."));
    }
  };

  const oauthError = oauthErrorMessage(searchParams.get("erro"));
  const pendingExpired = Boolean(socialProvider) && pending.isError;
  const showcase = selection.plan || selection.price ? (
    <PlanSummary selected={selected} loading={plansLoading} accessMode={selection.accessMode} />
  ) : undefined;

  return (
    <AuthShell active="register" loginHref={`/login${planQuery}`} registerHref={registerPath} showcase={showcase}>
      <AuthHeading
        title="Comece em"
        accent="poucos minutos"
        description={
          selection.accessMode === "PAID" && selection.plan
            ? "Crie sua conta e conclua a assinatura na etapa seguinte."
            : "7 dias para testar com seus pacientes antes de decidir."
        }
      />
      <Steps step={step} />

      {socialProvider && pending.isLoading ? (
        <div aria-hidden="true" className="h-64 animate-pulse rounded-[14px] bg-secondary" />
      ) : step === 1 ? (
        <div className="motion-safe:animate-[auth-swap_0.45s_cubic-bezier(.2,.8,.2,1)_both]">
          <SocialLogin origin="cadastro" next={registerPath} />
          <form onSubmit={accountForm.handleSubmit(onAccount)} noValidate className="grid gap-3.5">
            {(oauthError || pendingExpired) && <AuthAlert>{oauthError ?? oauthErrorMessage("invalid_pending")}</AuthAlert>}
            <AuthInput
              id="register-name"
              label="Nome completo"
              icon={User}
              autoComplete="name"
              placeholder="Como aparece no seu registro"
              error={accountForm.formState.errors.full_name?.message}
              {...accountForm.register("full_name")}
            />
            <AuthInput
              id="register-email"
              label="E-mail"
              icon={Mail}
              type="email"
              autoComplete="email"
              placeholder="voce@consultorio.com.br"
              error={accountForm.formState.errors.email?.message}
              {...accountForm.register("email")}
            />
            <PasswordInput
              id="register-password"
              label="Senha"
              icon={Lock}
              autoComplete="new-password"
              placeholder="Pelo menos 8 caracteres"
              meter
              value={passwordValue ?? ""}
              error={accountForm.formState.errors.password?.message}
              {...accountForm.register("password")}
            />
            <AuthSubmit>
              Continuar
              <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </AuthSubmit>
          </form>
        </div>
      ) : (
        <form
          onSubmit={practiceForm.handleSubmit(onPractice)}
          noValidate
          className="grid gap-3.5 motion-safe:animate-[auth-swap_0.45s_cubic-bezier(.2,.8,.2,1)_both]"
        >
          {identity && <ConnectedAs identity={identity} onSwitch={switchAccount} />}
          {formError && <AuthAlert key={formError}>{formError}</AuthAlert>}
          {identity && (
            <AuthInput
              id="register-social-name"
              label="Nome completo"
              icon={User}
              autoComplete="name"
              error={practiceForm.formState.errors.full_name?.message}
              {...practiceForm.register("full_name")}
            />
          )}
          <div className="grid gap-3.5 sm:grid-cols-2">
            <AuthInput
              id="register-phone"
              label="Celular"
              icon={Phone}
              type="tel"
              autoComplete="tel"
              placeholder="(11) 90000-0000"
              error={practiceForm.formState.errors.phone?.message}
              {...practiceForm.register("phone")}
            />
            <AuthInput
              id="register-crp"
              label="Registro profissional"
              icon={IdCard}
              placeholder="CRP 06/000000"
              error={practiceForm.formState.errors.crp?.message}
              {...practiceForm.register("crp")}
            />
          </div>
          <AuthInput
            id="register-specialty"
            label={
              <>
                Especialidade <span className="font-normal text-muted-foreground">(opcional)</span>
              </>
            }
            icon={Sparkles}
            placeholder="Psicologia clínica, TCC, infantil…"
            {...practiceForm.register("specialty")}
          />
          <Consent id="register-terms" error={practiceForm.formState.errors.terms_accepted?.message} {...practiceForm.register("terms_accepted")}>
            Li e aceito os{" "}
            <Link href="/termos-de-uso" target="_blank" className="font-medium text-primary hover:underline">
              Termos de uso
            </Link>
          </Consent>
          <Consent id="register-privacy" error={practiceForm.formState.errors.privacy_accepted?.message} {...practiceForm.register("privacy_accepted")}>
            Li e aceito a{" "}
            <Link href="/politica-de-privacidade" target="_blank" className="font-medium text-primary hover:underline">
              Política de privacidade
            </Link>
          </Consent>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
            <button
              type="button"
              onClick={identity ? switchAccount : () => setAccount(null)}
              aria-label="Voltar para a etapa 1"
              className="mt-1 grid size-12 place-items-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            </button>
            <AuthSubmit loading={practiceForm.formState.isSubmitting}>
              Criar conta
              <BadgeCheck aria-hidden="true" className="h-4 w-4" />
            </AuthSubmit>
          </div>
        </form>
      )}

      <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
        Já tem conta?{" "}
        <Link href={`/login${planQuery}`} className="font-medium text-primary hover:underline">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
