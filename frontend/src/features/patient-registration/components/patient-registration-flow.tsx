"use client";

import { AlertCircle, ArrowLeft, Lock } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/brand/logo-mark";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

import { HERO_PHOTO } from "@/features/landing/components/mocks";
import {
  EMPTY_FORM,
  type FieldErrors,
  type FieldName,
  type RegistrationForm,
  STEP_LABELS,
  firstStepWithError,
  mapServerErrors,
  stepsFor,
  toPayload,
  validateStep,
} from "../registration-form";
import {
  type RegistrationContext,
  RegistrationUnavailableError,
  RegistrationValidationError,
  registrationService,
  type UnavailableReason,
} from "../registration.service";
import { RegistrationStep, STEP_INTRO } from "./registration-fields";

type Phase =
  | { kind: "loading" }
  | { kind: "unavailable"; reason: UnavailableReason; message: string }
  | { kind: "error"; message: string }
  | { kind: "form" }
  | { kind: "done" };

const UNAVAILABLE_TITLE: Record<UnavailableReason, [string, string]> = {
  invalid: ["Link", "inválido."],
  expired: ["Este link", "expirou."],
  used: ["Cadastro", "já enviado."],
};

function Header() {
  return (
    <header className="lp-reg-top lp-wrap">
      <span className="lp-logo" aria-label="Elo Terapêutico">
        <LogoMark />
        elo
      </span>
      <span className="lp-reg-secure">
        <Lock aria-hidden="true" /> Conexão segura
      </span>
    </header>
  );
}

function Footer() {
  return (
    <footer className="lp-reg-foot lp-wrap">
      <span>Seus dados são enviados só para o consultório que pediu o cadastro.</span>
      <a href="/politica-de-privacidade" target="_blank" rel="noreferrer">
        Política de privacidade
      </a>
    </footer>
  );
}

function Photo({ priority = false }: { priority?: boolean }) {
  return (
    <figure className="lp-reg-photo">
      <Image
        src={HERO_PHOTO}
        alt="Casal de idosos sorrindo durante uma chamada de vídeo"
        fill
        priority={priority}
        quality={88}
        sizes="(min-width: 900px) 460px, 92vw"
      />
    </figure>
  );
}

/** Tela inteira para carregando, link indisponível, erro e sucesso. */
function StateScreen({
  label,
  title,
  text,
  loading,
}: {
  label: string;
  title?: [string, string];
  text?: string;
  loading?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap
          .timeline({ defaults: { ease: "expo.out" } })
          .from(".lp-line > span", { yPercent: 110, duration: 1.2, stagger: 0.1 }, 0.05)
          .from(".lp-reg-photo", { clipPath: "inset(14% 10% 14% 10% round 10px)", duration: 1.4 }, 0.1)
          .from(".lp-reg-photo img", { scale: 1.15, duration: 1.7 }, 0.1)
          .from("[data-fade]", { y: 16, autoAlpha: 0, duration: 0.9, stagger: 0.08 }, 0.4);
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [label] },
  );

  return (
    <section ref={root} className="lp-reg-state lp-wrap" aria-live="polite" aria-busy={loading}>
      <div>
        <p className="lp-label" data-fade>
          {label}
        </p>
        {loading ? (
          <div className="lp-reg-skel" style={{ marginTop: 22 }}>
            <i />
            <i />
            <i style={{ width: "60%" }} />
          </div>
        ) : (
          <>
            {title && (
              <h1>
                <span className="lp-line">
                  <span>{title[0]}</span>
                </span>
                <span className="lp-line">
                  <span className="lp-serif">{title[1]}</span>
                </span>
              </h1>
            )}
            {text && <p data-fade>{text}</p>}
          </>
        )}
      </div>
      <Photo priority />
    </section>
  );
}

export function PatientRegistrationFlow() {
  const tokenRef = useRef("");
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [context, setContext] = useState<RegistrationContext | null>(null);
  const [form, setForm] = useState<RegistrationForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [stepIndex, setStepIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [dirty, setDirty] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLFormElement>(null);

  const steps = stepsFor(form);
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const isLast = stepIndex >= steps.length - 1;

  // O token vem no fragmento (#token=...), que não vai para o servidor nem para
  // logs; sai da barra de endereço na hora e fica só em memória.
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const rawToken = fragment.get("token")?.trim() || "";
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    tokenRef.current = rawToken;
    if (!rawToken) {
      setPhase({
        kind: "unavailable",
        reason: "invalid",
        message: "Abra o link completo que o consultório enviou para você.",
      });
      return;
    }
    let active = true;
    registrationService
      .context(rawToken)
      .then((data) => {
        if (!active) return;
        setContext(data);
        setPhase({ kind: "form" });
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof RegistrationUnavailableError) {
          tokenRef.current = "";
          setPhase({ kind: "unavailable", reason: error.reason, message: error.message });
        } else {
          setPhase({
            kind: "error",
            message:
              error instanceof Error ? error.message : "Não foi possível abrir o cadastro.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Evita perder o que foi digitado ao fechar a aba sem querer.
  useEffect(() => {
    if (!dirty || phase.kind !== "form") return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, phase.kind]);

  useGSAP(
    () => {
      if (phase.kind !== "form") return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap
          .timeline({ defaults: { ease: "expo.out" } })
          .from(".lp-reg-title .lp-line > span", { yPercent: 110, duration: 1.2, stagger: 0.1 }, 0.05)
          .from(".lp-reg-aside .lp-reg-photo", { clipPath: "inset(14% 10% 14% 10% round 10px)", duration: 1.4 }, 0.1)
          .from(".lp-reg-aside .lp-reg-photo img", { scale: 1.15, duration: 1.7 }, 0.1)
          .from("[data-fade]", { y: 16, autoAlpha: 0, duration: 0.9, stagger: 0.06 }, 0.35)
          .from(".lp-reg-card", { y: 40, autoAlpha: 0, duration: 1.1 }, 0.3);
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [phase.kind] },
  );

  // Transição curta entre etapas.
  useGSAP(
    () => {
      if (phase.kind !== "form" || !cardRef.current) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(cardRef.current!.querySelectorAll("[data-step-anim]"), {
          y: 18,
          autoAlpha: 0,
          duration: 0.6,
          ease: "expo.out",
          stagger: 0.05,
        });
      });
      return () => mm.revert();
    },
    { scope: cardRef, dependencies: [step], revertOnUpdate: true },
  );

  const onChange = useCallback(
    <K extends FieldName>(field: K, value: RegistrationForm[K]) => {
      setDirty(true);
      setForm((current) => ({ ...current, [field]: value }));
      setErrors((current) => {
        if (!current[field]) return current;
        const next = { ...current };
        delete next[field];
        return next;
      });
    },
    [],
  );

  const scrollToCard = () => {
    const top = (cardRef.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 72;
    if (window.scrollY > top) window.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
  };

  const focusFirstError = (found: FieldErrors) => {
    const first = (Object.keys(found) as FieldName[])[0];
    if (!first) return;
    window.setTimeout(() => document.getElementById(`reg-${first}`)?.focus(), 50);
  };

  const goNext = async () => {
    const found = validateStep(step, form);
    if (Object.keys(found).length) {
      setErrors(found);
      focusFirstError(found);
      return;
    }
    if (!isLast) {
      setStepIndex((index) => index + 1);
      scrollToCard();
      return;
    }
    if (!context) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await registrationService.submit(tokenRef.current, toPayload(form, context.consent_version));
      tokenRef.current = "";
      setDirty(false);
      setPhase({ kind: "done" });
      window.scrollTo({ top: 0 });
    } catch (error) {
      if (error instanceof RegistrationUnavailableError) {
        tokenRef.current = "";
        setDirty(false);
        setPhase({ kind: "unavailable", reason: error.reason, message: error.message });
      } else if (error instanceof RegistrationValidationError) {
        const mapped = mapServerErrors(error.fields);
        setErrors(mapped);
        const target = firstStepWithError(steps, mapped);
        if (target) setStepIndex(steps.indexOf(target));
        const fields = error.fields as Record<string, unknown>;
        if (fields?.consent_version) {
          setSubmitError("O termo foi atualizado. Recarregue a página pelo link original.");
        } else {
          setSubmitError("Alguns campos precisam de ajuste antes do envio.");
        }
        focusFirstError(mapped);
      } else {
        setSubmitError(error instanceof Error ? error.message : "Não foi possível enviar agora.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const goBack = () => {
    setErrors({});
    setSubmitError("");
    setStepIndex((index) => Math.max(index - 1, 0));
    scrollToCard();
  };

  const firstName = context?.patient_first_name;

  return (
    <div ref={root} className="lp-reg">
      <Header />

      {phase.kind === "loading" && <StateScreen label="Cadastro do paciente" loading />}

      {phase.kind === "unavailable" && (
        <StateScreen
          label="Cadastro do paciente"
          title={UNAVAILABLE_TITLE[phase.reason]}
          text={phase.message}
        />
      )}

      {phase.kind === "error" && (
        <StateScreen
          label="Cadastro do paciente"
          title={["Algo saiu", "do lugar."]}
          text={`${phase.message} Se o problema continuar, abra o link de novo mais tarde.`}
        />
      )}

      {phase.kind === "done" && (
        <StateScreen
          label={context?.clinic_name ?? "Cadastro do paciente"}
          title={["Obrigado,", firstName ? `${firstName}.` : "tudo certo."]}
          text={`Seu cadastro foi enviado para ${context?.clinic_name ?? "o consultório"}. A equipe confere as informações antes de atualizar a ficha. Você já pode fechar esta página.`}
        />
      )}

      {phase.kind === "form" && context && (
        <main className="lp-reg-main lp-wrap">
          <aside className="lp-reg-aside">
            <p className="lp-label" data-fade>
              Cadastro do paciente · {context.clinic_name}
            </p>
            <h1 className="lp-reg-title">
              <span className="lp-line">
                <span>Olá,</span>
              </span>
              <span className="lp-line">
                <span className="lp-serif">{firstName ? `${firstName}.` : "que bom te ver."}</span>
              </span>
            </h1>
            <p className="lp-reg-lead" data-fade>
              {context.clinic_name} pediu alguns dados para preparar seu atendimento. Leva
              poucos minutos, e o link vale até{" "}
              {new Date(context.expires_at).toLocaleDateString("pt-BR")}.
            </p>
            <Photo />
            <ol className="lp-reg-steps" aria-label="Etapas do cadastro">
              {steps.map((item, index) => (
                <li
                  key={item}
                  className={index < stepIndex ? "is-done" : undefined}
                  aria-current={index === stepIndex ? "step" : undefined}
                >
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <span>{STEP_LABELS[item]}</span>
                  <i aria-hidden="true" />
                </li>
              ))}
            </ol>
          </aside>

          <div>
            <div className="lp-reg-progress" aria-hidden="true">
              <div className="lp-reg-progress-row">
                <b>{STEP_LABELS[step]}</b>
                <span>
                  {stepIndex + 1} de {steps.length}
                </span>
              </div>
              <div className="lp-reg-bar">
                <i style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
              </div>
            </div>

            <form
              ref={cardRef}
              className="lp-reg-card"
              noValidate
              aria-labelledby="reg-step-title"
              onSubmit={(event) => {
                event.preventDefault();
                void goNext();
              }}
            >
              <div className="lp-reg-card-head" data-step-anim>
                <span className="lp-label">
                  Etapa {String(stepIndex + 1).padStart(2, "0")} /{" "}
                  {String(steps.length).padStart(2, "0")}
                </span>
                <h2 id="reg-step-title">{STEP_LABELS[step]}</h2>
                <p>{STEP_INTRO[step]}</p>
              </div>

              {submitError && (
                <p className="lp-reg-alert" role="alert">
                  <AlertCircle aria-hidden="true" />
                  {submitError}
                </p>
              )}

              <div data-step-anim key={step}>
                <RegistrationStep
                  step={step}
                  form={form}
                  errors={errors}
                  onChange={onChange}
                  consentText={context.consent_text}
                />
              </div>

              <div className="lp-reg-actions">
                {stepIndex > 0 ? (
                  <button type="button" className="lp-reg-back" onClick={goBack}>
                    <ArrowLeft size={16} aria-hidden="true" /> Voltar
                  </button>
                ) : (
                  <span />
                )}
                <button type="submit" className="lp-btn" disabled={submitting}>
                  {submitting ? (
                    <>
                      <span className="lp-reg-spin" aria-hidden="true" /> Enviando…
                    </>
                  ) : isLast ? (
                    <>
                      Enviar cadastro <span className="lp-btn-dot" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      Continuar <span className="lp-btn-dot" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </main>
      )}

      <Footer />
    </div>
  );
}
