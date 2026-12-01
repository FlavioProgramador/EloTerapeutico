"use client";

import Image from "next/image";
import { useRef } from "react";
import { Lock } from "lucide-react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

import { openPatientSheet } from "../patient-link";
import { LogoMark } from "./logo";
import { HERO_PHOTO } from "./mocks";

const STEPS = [
  ["Complete seu cadastro", "Seus dados vão direto para a ficha, com o consentimento que você escolher."],
  ["Confirme ou remarque a sessão", "Um toque no lembrete e a agenda do consultório já se atualiza."],
  ["Entre na teleconsulta", "Pelo navegador, com vídeo cifrado de ponta a ponta."],
  ["Responda formulários", "Só quem atende você lê as respostas."],
] as const;

/** Seção para quem chegou à landing como paciente. */
export function Patients() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-patients h2", {
          y: 50,
          autoAlpha: 0,
          duration: 1.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-patients h2", start: "top 85%" },
        });
        gsap.from(".lp-patients-steps li", {
          y: 24,
          autoAlpha: 0,
          duration: 0.9,
          stagger: 0.08,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-patients-steps", start: "top 88%" },
        });
        gsap.from(".lp-patients-phone", {
          y: 60,
          rotate: -2,
          autoAlpha: 0,
          duration: 1.2,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-patients-visual", start: "top 75%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-patients" id="pacientes" aria-labelledby="lp-patients-title">
      <div className="lp-wrap lp-patients-grid">
        <div>
          <span className="lp-label">Para pacientes</span>
          <h2 id="lp-patients-title">
            Seu consultório cuida do caminho. Você só <span className="lp-serif">segue o link.</span>
          </h2>
          <p className="lp-patients-lead">
            Você não precisa criar conta nem decorar senha. Quando houver algo para você, o consultório envia um link
            pessoal por WhatsApp ou e-mail.
          </p>
          <ol className="lp-patients-steps">
            {STEPS.map(([title, text], index) => (
              <li key={title}>
                <span className="lp-mod-n">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <b>{title}</b>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="lp-patients-actions">
            <button type="button" className="lp-btn" onClick={() => openPatientSheet()}>
              Tenho um link <span className="lp-btn-dot" aria-hidden="true" />
            </button>
            <button type="button" className="lp-btn lp-btn-ghost" onClick={() => openPatientSheet({ faq: true })}>
              Não recebi o link
            </button>
          </div>
        </div>

        <figure className="lp-patients-visual">
          <div className="lp-patients-photo">
            <Image src={HERO_PHOTO} alt="Casal de idosos sorrindo diante do celular" fill sizes="(min-width: 1024px) 50vw, 90vw" />
          </div>
          <div className="lp-patients-phone" aria-hidden="true">
            <div className="lp-patients-phone-h">
              <LogoMark />
              <b>Consultório</b>
              <span>agora</span>
            </div>
            <p className="lp-patients-bubble">
              Olá! Para agilizar seu primeiro atendimento, complete seu cadastro: <u>link pessoal</u>
            </p>
            <div className="lp-patients-tags">
              <span className="lp-tag lp-tag-wait">válido por 7 dias</span>
              <span className="lp-tag lp-tag-wait">uso único</span>
            </div>
          </div>
          <span className="lp-patients-safe" aria-hidden="true">
            <Lock size={14} />
            Seus dados, só com seu consultório
          </span>
        </figure>
      </div>
    </section>
  );
}
