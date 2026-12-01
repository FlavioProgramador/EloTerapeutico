"use client";

import { Fragment, useRef } from "react";

import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "@/lib/motion/gsap";

const ITEMS = [
  "Agenda",
  "Prontuário",
  "Financeiro",
  "Documentos",
  "Formulários",
  "Teleatendimento",
  "Relatórios",
];

/** Faixa com os módulos em loop contínuo; acelera e inverte com a rolagem. */
export function ModulesMarquee() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const loop = gsap.to(".lp-marquee-track", { xPercent: -50, duration: 38, ease: "none", repeat: -1 });
        const trigger = ScrollTrigger.create({
          trigger: root.current,
          start: "top bottom",
          end: "bottom top",
          onUpdate: (self) => {
            const speed = Math.min(4, 1 + Math.abs(self.getVelocity()) / 600);
            const direction = self.direction < 0 ? -1 : 1;
            gsap.to(loop, { timeScale: direction * speed, duration: 0.3, overwrite: true });
            gsap.to(loop, { timeScale: direction, duration: 1.2, delay: 0.3 });
          },
        });
        return () => trigger.kill();
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  // A lista aparece duas vezes para o loop fechar sem emenda.
  const doubled = [...ITEMS, ...ITEMS];
  return (
    <div ref={root} className="lp-marquee" aria-hidden="true">
      <div className="lp-marquee-track">
        {doubled.map((item, index) => (
          <Fragment key={`${item}-${index}`}>
            <span className={index % 2 === 1 ? "lp-outline" : undefined}>{item}</span>
            <i />
          </Fragment>
        ))}
      </div>
    </div>
  );
}
