"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

import { AgendaToday, HERO_PHOTO, PaymentCard } from "./mocks";

export function LandingHero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap
          .timeline({ defaults: { ease: "expo.out" } })
          .from(".lp-hero-title .lp-line > span", { yPercent: 110, duration: 1.3, stagger: 0.12 }, 0.1)
          .from(".lp-hero-photo", { clipPath: "inset(14% 10% 14% 10% round 10px)", duration: 1.5 }, 0.15)
          .from(".lp-hero-photo img", { scale: 1.15, duration: 1.8 }, 0.15)
          .from(".lp-attach-pay", { y: -30, autoAlpha: 0, duration: 1 }, 0.7)
          .from(".lp-attach-agenda", { y: 40, autoAlpha: 0, duration: 1 }, 0.8)
          .from("[data-hero-fade]", { y: 18, autoAlpha: 0, duration: 0.9, stagger: 0.08 }, 0.5);

        // Os cartões flutuam devagar, presos à foto.
        gsap.utils.toArray<HTMLElement>("[data-float]").forEach((el, index) => {
          gsap.to(el, {
            y: Number(el.dataset.float) * 8,
            duration: 3 + index,
            ease: "sine.inOut",
            yoyo: true,
            repeat: -1,
            delay: 1.6,
          });
        });
      });
      mm.add(`${MOTION_OK} and (min-width: 900px)`, () => {
        gsap.to(".lp-hero-visual", {
          yPercent: -8,
          ease: "none",
          scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-hero lp-wrap" aria-labelledby="lp-hero-title">
      <div className="lp-hero-grid">
        <div>
          <p className="lp-label" style={{ color: "var(--lp-muted)" }} data-hero-fade>
            Gestão para psicólogos e terapeutas
          </p>
          <h1 className="lp-hero-title" id="lp-hero-title">
            <span className="lp-line">
              <span>Cuidar</span>
            </span>
            <span className="lp-line lp-indent">
              <span>
                leva <span className="lp-serif">tempo.</span>
              </span>
            </span>
          </h1>
          <div className="lp-hero-sub" data-hero-fade>
            <p>
              O Elo organiza agenda, prontuário e financeiro do consultório para que esse tempo volte para
              quem você atende.
            </p>
            <div className="lp-hero-cta">
              <Link className="lp-btn" href="/register">
                Começar 7 dias grátis <span className="lp-btn-dot" aria-hidden="true" />
              </Link>
              <a className="lp-btn lp-btn-ghost" href="#modulos">
                Ver por dentro
              </a>
            </div>
          </div>
        </div>

        <div className="lp-hero-visual">
          <figure className="lp-hero-photo">
            <Image
              src={HERO_PHOTO}
              alt="Casal de idosos sorrindo durante uma chamada de vídeo"
              fill
              priority
              quality={92}
              sizes="(min-width: 1024px) 460px, 82vw"
            />
          </figure>
          <div className="lp-attach lp-attach-pay" data-float="-1" aria-hidden="true">
            <PaymentCard />
          </div>
          <div className="lp-attach lp-attach-agenda" data-float="1" aria-hidden="true">
            <AgendaToday compact />
          </div>
        </div>
      </div>

      <div className="lp-hero-meta lp-label" data-hero-fade>
        <ul>
          <li>7 dias de teste</li>
          <li>Sem instalar nada</li>
          <li>Prontuário criptografado</li>
        </ul>
        <a className="lp-scroll-cue" href="#manifesto">
          Role para baixo
          <span className="lp-circle" aria-hidden="true">
            ↓
          </span>
        </a>
      </div>
    </section>
  );
}
