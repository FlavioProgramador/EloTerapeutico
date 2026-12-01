"use client";

import { useRef, useState } from "react";
import { Lock } from "lucide-react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

/*
 * Demonstração do que cada papel enxerga no prontuário. Reflete a regra do
 * backend: recepção e financeiro não têm `records.view`; a recepção também
 * não vê valores (não tem `finances.view`).
 */
const ROLES = {
  therapist: "Terapeuta",
  reception: "Recepção",
  finance: "Financeiro",
} as const;

type Role = keyof typeof ROLES;

const FACTS = [
  ["Criptografado no banco", "Anamnese e evoluções são gravadas cifradas."],
  ["Trilha de auditoria", "Quem abriu, exportou ou alterou fica registrado."],
  ["Vídeo ponta a ponta", "O teleatendimento é cifrado no navegador de quem participa."],
] as const;

export function Privacy() {
  const root = useRef<HTMLElement>(null);
  const [role, setRole] = useState<Role>("therapist");
  const locked = role !== "therapist";

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-privacy h2", {
          y: 50,
          autoAlpha: 0,
          duration: 1.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-privacy h2", start: "top 85%" },
        });
        gsap.from(".lp-record", {
          y: 60,
          rotate: 1.5,
          autoAlpha: 0,
          duration: 1.2,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-record", start: "top 85%" },
        });
        gsap.from(".lp-columns-dark > div", {
          y: 24,
          autoAlpha: 0,
          duration: 0.9,
          stagger: 0.08,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-columns-dark", start: "top 90%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-dark lp-privacy" id="sigilo" aria-labelledby="lp-privacy-title">
      <div className="lp-wrap">
        <div className="lp-privacy-grid">
          <div>
            <span className="lp-label">Sigilo</span>
            <h2 id="lp-privacy-title">
              O prontuário é de quem <span className="lp-serif">atende.</span>
            </h2>
            <p className="lp-lead-dark">
              A recepção marca sessões e o financeiro cobra. Nenhum dos dois lê anamnese ou evoluções. Escolha
              um papel e veja o que cada pessoa enxerga.
            </p>
            <div className="lp-roles" role="group" aria-label="Ver o prontuário como">
              {(Object.keys(ROLES) as Role[]).map((key) => (
                <button key={key} type="button" aria-pressed={role === key} onClick={() => setRole(key)}>
                  {ROLES[key]}
                </button>
              ))}
            </div>
          </div>

          <article
            className={cn("lp-record", locked && "is-locked", role === "reception" && "is-no-money")}
            aria-live="polite"
          >
            <div className="lp-record-h">
              <div>
                <b>Ana C.</b>
                <span>Paciente desde mar/2025 · individual</span>
              </div>
              <span className="lp-tag lp-tag-dark">Vendo como {ROLES[role].toLowerCase()}</span>
            </div>
            <dl className="lp-record-fields">
              <div>
                <dt>Próxima sessão</dt>
                <dd>qui, 27/11 · 08:00</dd>
              </div>
              <div>
                <dt>Modalidade</dt>
                <dd>Presencial</dd>
              </div>
              <div>
                <dt>Valor da sessão</dt>
                <dd className="lp-money" aria-hidden={role === "reception"}>
                  R$ 160,00
                </dd>
              </div>
            </dl>
            <div className="lp-record-body">
              <span className="lp-label">Evolução · sessão 12</span>
              <p className="lp-record-text" aria-hidden={locked}>
                Relata semana mais estável e retomada das caminhadas. Trabalhamos estratégias para os momentos
                de ansiedade no trabalho e combinamos registrar o sono até a próxima sessão.
              </p>
              <div className="lp-lock-note">
                <span>
                  <Lock aria-hidden="true" size={14} />
                  Conteúdo clínico restrito a quem atende
                </span>
              </div>
            </div>
            <span className="sr-only">
              {locked ? "O conteúdo clínico fica oculto para este papel." : "O terapeuta vê o prontuário completo."}
            </span>
          </article>
        </div>

        <div className="lp-columns lp-columns-dark">
          {FACTS.map(([title, text]) => (
            <div key={title}>
              <b>{title}</b>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
