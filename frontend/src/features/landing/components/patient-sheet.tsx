"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";

import { gsap, prefersReducedMotion } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import { OPEN_PATIENT_SHEET, PATIENT_LINK_LABEL, parsePatientLink } from "../patient-link";
import { LogoMark } from "./logo";

const KINDS = [
  ["Cadastro", "Completar seus dados"],
  ["Sessão", "Confirmar ou remarcar"],
  ["Teleconsulta", "Entrar na chamada"],
  ["Formulário", "Responder ao consultório"],
] as const;

const FAQ = [
  [
    "Não recebi o link",
    "Fale com o seu consultório pelo canal de sempre e peça um novo. Por segurança, o Elo não envia links a quem o consultório não cadastrou.",
  ],
  [
    "Meu link expirou",
    "Os links valem por alguns dias e alguns são de uso único. Peça um novo ao consultório; o antigo deixa de funcionar.",
  ],
  ["Preciso criar conta ou senha?", "Não. O link já identifica você com segurança. Não compartilhe esse link com outras pessoas."],
  [
    "Quem vê os meus dados?",
    "Só o seu consultório. O prontuário é criptografado e o Elo segue a LGPD: você pode pedir ao consultório acesso ou exclusão dos seus dados.",
  ],
] as const;

const ERRORS = {
  empty: "Cole o link que você recebeu.",
  invalid: "Não consegui ler esse link. Copie de novo a mensagem do consultório.",
  foreign: "Esse link não é do Elo. Por segurança, abra só links enviados pelo seu consultório.",
  unknown: "Esse não parece um link de paciente. Confira a mensagem ou peça um novo link ao consultório.",
} as const;

/** Painel lateral para pacientes: explica o acesso por link e abre o link colado. */
export function PatientSheet() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<{ tone: "muted" | "ok" | "error"; text: string }>({
    tone: "muted",
    text: "O link vem no WhatsApp ou no e-mail do consultório.",
  });
  const [faqOpen, setFaqOpen] = useState<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const faqRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const inputId = useId();
  const messageId = useId();

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ faq?: boolean }>).detail ?? {};
      returnFocus.current = document.activeElement as HTMLElement | null;
      setFaqOpen(detail.faq ? 0 : null);
      setOpen(true);
      window.requestAnimationFrame(() => (detail.faq ? faqRef.current : inputRef.current)?.focus());
    };
    window.addEventListener(OPEN_PATIENT_SHEET, onOpen);
    return () => window.removeEventListener(OPEN_PATIENT_SHEET, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.documentElement.style.overflow = "hidden";
    if (!prefersReducedMotion() && panelRef.current) {
      gsap.from(panelRef.current.querySelectorAll("[data-rise]"), {
        y: 24,
        autoAlpha: 0,
        duration: 0.7,
        stagger: 0.05,
        ease: "expo.out",
      });
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function close() {
    setOpen(false);
    returnFocus.current?.focus();
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = parsePatientLink(value, window.location.origin);
    if (!result.ok) {
      setMessage({ tone: "error", text: ERRORS[result.reason] });
      return;
    }
    setMessage({ tone: "ok", text: PATIENT_LINK_LABEL[result.kind] });
    window.location.assign(result.href);
  }

  if (!open) return null;

  return (
    <div className="lp-psheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="lp-psheet-backdrop" onClick={close} aria-hidden="true" />
      <div ref={panelRef} className="lp-psheet-panel">
        <div className="lp-overlay-top">
          <span className="lp-logo">
            <LogoMark />
            elo
          </span>
          <button className="lp-overlay-close" type="button" aria-label="Fechar" onClick={close}>
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        <span className="lp-label lp-psheet-label" data-rise>
          Para pacientes
        </span>
        <h2 id={titleId} data-rise>
          Que bom ter você <span className="lp-serif">aqui.</span>
        </h2>
        <p className="lp-psheet-lead" data-rise>
          Pacientes não criam conta no Elo. Tudo chega por um link pessoal que o seu consultório envia, e cada link
          abre só o que é seu.
        </p>

        <form className="lp-paste" onSubmit={submit} noValidate>
          <label htmlFor={inputId}>Recebeu um link? Cole aqui para abrir</label>
          <div className="lp-paste-row">
            <input
              ref={inputRef}
              id={inputId}
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://…"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              aria-describedby={messageId}
              aria-invalid={message.tone === "error" || undefined}
            />
            <button className="lp-btn lp-btn-light" type="submit">
              Abrir <span className="lp-btn-dot" aria-hidden="true" />
            </button>
          </div>
          <p id={messageId} role="status" className={cn("lp-paste-msg", `is-${message.tone}`)}>
            {message.text}
          </p>
        </form>

        <ul className="lp-psheet-kinds" aria-label="O que um link pode abrir" data-rise>
          {KINDS.map(([title, text]) => (
            <li key={title}>
              <b>{title}</b>
              <span>{text}</span>
            </li>
          ))}
        </ul>

        <div className="lp-psheet-faq">
          {FAQ.map(([question, answer], index) => {
            const expanded = faqOpen === index;
            return (
              <div key={question}>
                <button
                  ref={index === 0 ? faqRef : undefined}
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`${titleId}-faq-${index}`}
                  onClick={() => setFaqOpen(expanded ? null : index)}
                >
                  {question}
                  <span aria-hidden="true">+</span>
                </button>
                <p id={`${titleId}-faq-${index}`} hidden={!expanded}>
                  {answer}
                </p>
              </div>
            );
          })}
        </div>

        <div className="lp-psheet-foot" data-rise>
          <span>É terapeuta?</span>
          <Link className="lp-btn lp-btn-outline-light" href="/login" onClick={() => setOpen(false)}>
            Entrar no Elo
          </Link>
        </div>
      </div>
    </div>
  );
}
