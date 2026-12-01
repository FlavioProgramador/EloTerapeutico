"use client";

import { useRef } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

/* Fatos do produto, não métricas de uso. */
const FACTS = [
  { value: 7, unit: "dias", title: "Teste grátis", text: "Use com seus pacientes antes de decidir." },
  { value: 9, title: "Módulos conectados", text: "Da agenda ao relatório, sem planilha paralela." },
  { value: 1, title: "Lugar para tudo", text: "A mesma sessão vale na agenda, no prontuário e no caixa." },
  { value: 0, title: "Instalações", text: "Funciona no navegador do computador e do celular." },
];

export function Facts() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-fact", {
          y: 24,
          autoAlpha: 0,
          duration: 0.9,
          stagger: 0.08,
          ease: "power3.out",
          scrollTrigger: { trigger: root.current, start: "top 85%" },
        });
        gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
          const end = Number(el.dataset.count);
          const counter = { value: 0 };
          gsap.to(counter, {
            value: end,
            duration: 1.4,
            ease: "power2.out",
            scrollTrigger: { trigger: el, start: "top 90%" },
            onUpdate: () => {
              el.textContent = String(Math.round(counter.value));
            },
          });
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-facts lp-wrap" aria-label="O Elo em números">
      <div className="lp-facts-grid">
        {FACTS.map((fact) => (
          <div key={fact.title} className="lp-fact">
            <span className="lp-fact-num">
              <span data-count={fact.value}>{fact.value}</span>
              {fact.unit && <sup>{fact.unit}</sup>}
            </span>
            <b>{fact.title}</b>
            <p>{fact.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
