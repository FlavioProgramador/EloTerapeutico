"use client";

import Image from "next/image";
import { Fragment, useRef } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

import { HERO_PHOTO } from "./mocks";

function Words({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  return (
    <>
      {parts.map((part, index) =>
        /^\s+$/.test(part) || !part ? (
          <Fragment key={index}>{part}</Fragment>
        ) : (
          <span key={index} data-word>
            {part}
          </span>
        ),
      )}
    </>
  );
}

const LockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.4" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

export function Manifesto() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        // As palavras ganham tinta conforme a rolagem; sem JS, o texto fica inteiro.
        gsap.fromTo(
          "[data-word], .lp-pill",
          { opacity: 0.18 },
          {
            opacity: 1,
            stagger: 0.08,
            ease: "none",
            scrollTrigger: { trigger: ".lp-manifesto-text", start: "top 78%", end: "bottom 50%", scrub: true },
          },
        );
        gsap.from(".lp-columns > div", {
          y: 24,
          autoAlpha: 0,
          duration: 0.9,
          stagger: 0.1,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-columns", start: "top 85%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-manifesto lp-wrap" id="manifesto" aria-label="Para quem é o Elo">
      <p className="lp-manifesto-text">
        <Words text="O Elo junta a agenda, o prontuário" />{" "}
        <span className="lp-pill lp-pill-lock" aria-hidden="true">
          <LockIcon />
        </span>{" "}
        <Words text="e as cobranças" />{" "}
        <span className="lp-pill lp-pill-pay" aria-hidden="true">
          PAGO
        </span>{" "}
        <Words text="do consultório em um lugar só, para que a sua atenção fique com quem está" />{" "}
        <span className="lp-pill lp-pill-photo" aria-hidden="true">
          <Image src={HERO_PHOTO} alt="" fill sizes="80px" />
        </span>{" "}
        <Words text="na sua frente." />
      </p>
      <div className="lp-columns">
        <div>
          <span className="lp-label">Para quem</span>
          <p>Psicólogos, psicanalistas e terapeutas.</p>
        </div>
        <div>
          <span className="lp-label">Como</span>
          <p>Sozinho ou em clínica, com equipe de apoio.</p>
        </div>
        <div>
          <span className="lp-label">Com que cuidado</span>
          <p>Prontuário restrito a quem atende.</p>
        </div>
      </div>
    </section>
  );
}
