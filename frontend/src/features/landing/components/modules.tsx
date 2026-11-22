"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import {
  AgendaToday,
  DocumentScreen,
  EvolutionScreen,
  FormScreen,
  ReceivablesScreen,
  ReportScreen,
  VideoScreen,
} from "./mocks";

/* Somente módulos que existem no produto. */
const MODULES: Array<{ id: string; name: string; text: string; tint: string; screen: ReactNode }> = [
  { id: "agenda", name: "Agenda", text: "Sessões individuais, de casal e por vídeo, com remarcação e lembretes pelo WhatsApp.", tint: "lp-tint-sage", screen: <AgendaToday /> },
  { id: "record", name: "Prontuário", text: "Anamnese versionada, evoluções, metas do tratamento e exportação em PDF.", tint: "lp-tint-sand", screen: <EvolutionScreen /> },
  { id: "pay", name: "Financeiro", text: "Cobranças por sessão ou mensalidade, com o que entrou e o que falta receber.", tint: "lp-tint-clay", screen: <ReceivablesScreen /> },
  { id: "doc", name: "Documentos", text: "Declarações, atestados e relatórios a partir de modelos, com numeração.", tint: "lp-tint-lilac", screen: <DocumentScreen /> },
  { id: "form", name: "Formulários", text: "Questionários enviados por link, com as respostas guardadas no prontuário.", tint: "lp-tint-mint", screen: <FormScreen /> },
  { id: "live", name: "Teleatendimento", text: "Sala de vídeo no navegador, sem instalar nada, criptografada de ponta a ponta.", tint: "lp-tint-ink", screen: <VideoScreen /> },
  { id: "report", name: "Relatórios", text: "Atendimentos, faltas e receita do consultório, por período.", tint: "lp-tint-sky", screen: <ReportScreen /> },
];

export function Modules() {
  const root = useRef<HTMLElement>(null);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const [active, setActive] = useState(MODULES[0].id);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-head", {
          y: 50,
          autoAlpha: 0,
          duration: 1.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-head", start: "top 85%" },
        });
        gsap.from(".lp-mod-list li", {
          y: 20,
          autoAlpha: 0,
          duration: 0.8,
          stagger: 0.05,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-mod-list", start: "top 85%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowDown" ? 1 : MODULES.length - 1)) % MODULES.length;
    tabs.current[next]?.focus();
    setActive(MODULES[next].id);
  };

  return (
    <section ref={root} className="lp-modules lp-wrap" id="modulos" aria-labelledby="lp-mod-title">
      <div className="lp-head">
        <div>
          <span className="lp-label">Módulos</span>
          <h2 id="lp-mod-title">
            Tudo o que o consultório usa, no mesmo <span className="lp-serif">lugar.</span>
          </h2>
        </div>
        <p>
          A sessão marcada na agenda é a mesma que entra no prontuário e que vira cobrança. Nada precisa ser
          digitado duas vezes.
        </p>
      </div>

      <div className="lp-mod-grid">
        <ul className="lp-mod-list" role="tablist" aria-label="Módulos do Elo" aria-orientation="vertical">
          {MODULES.map((module, index) => (
            <li key={module.id} role="presentation">
              <button
                ref={(node) => {
                  tabs.current[index] = node;
                }}
                className="lp-mod-btn"
                type="button"
                role="tab"
                id={`lp-tab-${module.id}`}
                aria-selected={active === module.id}
                aria-controls="lp-mod-stage"
                tabIndex={active === module.id ? 0 : -1}
                onClick={() => setActive(module.id)}
                onMouseEnter={() => {
                  if (window.matchMedia("(hover: hover)").matches) setActive(module.id);
                }}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                <span className="lp-mod-n">{String(index + 1).padStart(2, "0")}</span>
                <span className="lp-mod-t">{module.name}</span>
                <span className="lp-mod-a" aria-hidden="true">
                  →
                </span>
                <span className="lp-mod-d">{module.text}</span>
              </button>
            </li>
          ))}
        </ul>

        <div
          className="lp-stage"
          id="lp-mod-stage"
          role="tabpanel"
          aria-labelledby={`lp-tab-${active}`}
          aria-label="Tela demonstrativa com dados fictícios"
        >
          {MODULES.map((module) => (
            <div
              key={module.id}
              className={cn("lp-stage-panel", module.tint, active === module.id && "is-on")}
              aria-hidden={active !== module.id}
            >
              {module.screen}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
