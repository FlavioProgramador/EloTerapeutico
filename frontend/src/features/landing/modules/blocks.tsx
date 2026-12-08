"use client";

/*
 * Blocos das páginas da landing (módulos, recursos, pacientes e segurança).
 * Mesmas animações da página inicial: GSAP + ScrollTrigger, sempre dentro de
 * `matchMedia(MOTION_OK)` para respeitar quem pede menos movimento.
 */

import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import { Closing } from "../components/closing";
import { LandingNav } from "../components/nav";
import { SiteMetrics } from "../components/site-metrics";
import { landingSans, landingSerif } from "../fonts";
import { fillRows } from "./grid";
import type { Photo } from "./types";

export function PageShell({ children }: { children: ReactNode }) {
  // Fontes e imagens mudam a altura da página: recalcula os gatilhos de rolagem depois que carregam.
  useEffect(() => {
    // O ScrollTrigger guarda a última rolagem vista. Ao chegar de outra página,
    // ela ainda é a da página anterior, e o refresh devolveria a página nova para lá.
    window.dispatchEvent(new Event("scroll"));
    ScrollTrigger.clearScrollMemory();
    const refresh = () => ScrollTrigger.refresh();
    void document.fonts?.ready.then(refresh);
    window.addEventListener("load", refresh);
    const timer = window.setTimeout(refresh, 1500);
    return () => {
      window.removeEventListener("load", refresh);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div className={`lp ${landingSans.variable} ${landingSerif.variable}`}>
      <SiteMetrics />
      <LandingNav />
      <main id="topo">{children}</main>
      <Closing />
    </div>
  );
}

export interface HeroProps {
  crumb: Array<[string, string?]>;
  title: [string, string];
  lead: string;
  photo: Photo;
  screen: ReactNode;
  floats: [ReactNode, ReactNode];
  stats: Array<{ value: number; suffix?: string; label: string }>;
  secondary?: [string, string];
}

/** Topo: título que sobe, foto que se abre, tela e cartões que flutuam e números que contam. */
export function HeroBlock({ crumb, title, lead, photo, screen, floats, stats, secondary }: HeroProps) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap
          .timeline({ defaults: { ease: "expo.out" } })
          .from(".lp-hero-title .lp-line > span", { yPercent: 110, duration: 1.3, stagger: 0.12 }, 0.1)
          .from(".lp-mh-photo", { clipPath: "inset(16% 12% 16% 12% round 14px)", duration: 1.6 }, 0.15)
          .from(".lp-mh-photo img", { scale: 1.18, duration: 1.9 }, 0.15)
          .from(".lp-mh-screen", { y: 80, autoAlpha: 0, duration: 1.3 }, 0.55)
          .from(".lp-mh-float", { y: 40, autoAlpha: 0, duration: 1, stagger: 0.15 }, 0.85)
          .from("[data-hero-fade]", { y: 18, autoAlpha: 0, duration: 0.9, stagger: 0.08 }, 0.45);
        gsap.utils.toArray<HTMLElement>(".lp-mh-float").forEach((el, index) => {
          gsap.to(el, { y: index ? 10 : -10, duration: 3 + index, ease: "sine.inOut", yoyo: true, repeat: -1, delay: 1.8 });
        });
        gsap.to(".lp-mh-photo img", {
          yPercent: 8,
          ease: "none",
          scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
        });
        gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
          const state = { value: 0 };
          gsap.to(state, {
            value: Number(el.dataset.count),
            duration: 1.6,
            ease: "power2.out",
            delay: 0.9,
            onUpdate: () => {
              el.textContent = String(Math.round(state.value));
            },
          });
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-mh lp-wrap" aria-labelledby="lp-mh-title">
      <div className="lp-mh-copy">
        <nav className="lp-crumbs lp-label" aria-label="Você está em" data-hero-fade>
          {crumb.map(([label, href], index) => (
            <span key={label} className="lp-crumb">
              {index ? <span aria-hidden="true">/</span> : null}
              {href ? <Link href={href}>{label}</Link> : <span aria-current="page">{label}</span>}
            </span>
          ))}
        </nav>
        <h1 className="lp-hero-title lp-mh-title" id="lp-mh-title">
          <span className="lp-line">
            <span>{title[0]}</span>
          </span>
          <span className="lp-line">
            <span className="lp-serif">{title[1]}</span>
          </span>
        </h1>
        <p className="lp-mh-lead" data-hero-fade>
          {lead}
        </p>
        <div className="lp-hero-cta" data-hero-fade>
          <Link className="lp-btn" href="/register">
            Testar 7 dias grátis <span className="lp-btn-dot" aria-hidden="true" />
          </Link>
          {secondary ? (
            <a className="lp-btn lp-btn-ghost" href={secondary[1]}>
              {secondary[0]}
            </a>
          ) : null}
        </div>
        <dl className="lp-mh-stats" data-hero-fade>
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>
                <span data-count={stat.value}>{stat.value}</span>
                {stat.suffix}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="lp-mh-visual" aria-hidden="true">
        <figure className="lp-mh-photo">
          <Image src={photo.src} alt="" fill priority sizes="(min-width: 1024px) 52vw, 92vw" quality={80} />
        </figure>
        <div className="lp-mh-screen">{screen}</div>
        <div className="lp-mh-float lp-mh-f1">{floats[0]}</div>
        <div className="lp-mh-float lp-mh-f2">{floats[1]}</div>
      </div>
    </section>
  );
}

/** Antes e depois, com a foto em parallax e o "antes" riscado por uma linha. */
export function BeforeAfter({ photo, title, items, label = "Antes e depois" }: {
  photo: Photo;
  title: [string, string];
  items: Array<{ before: string; after: string }>;
  label?: string;
}) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.fromTo(
          ".lp-pain-photo img",
          { yPercent: -8, scale: 1.12 },
          { yPercent: 8, ease: "none", scrollTrigger: { trigger: root.current, start: "top bottom", end: "bottom top", scrub: true } },
        );
        gsap.from(".lp-pain-item", { immediateRender: false,
          x: 40,
          autoAlpha: 0,
          duration: 0.9,
          stagger: 0.1,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-pain-list", start: "top 80%" },
        });
        gsap.from(".lp-pain-strike", { immediateRender: false,
          scaleX: 0,
          duration: 0.6,
          stagger: 0.1,
          delay: 0.5,
          ease: "power2.inOut",
          scrollTrigger: { trigger: ".lp-pain-list", start: "top 80%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <section ref={root} className="lp-pains lp-wrap" aria-labelledby="lp-pains-title">
      <figure className="lp-pain-photo">
        <Image src={photo.src} alt={photo.alt} fill sizes="(min-width: 1024px) 44vw, 92vw" quality={78} />
      </figure>
      <div>
        <span className="lp-label">{label}</span>
        <h2 id="lp-pains-title">
          {title[0]} <span className="lp-serif">{title[1]}</span>
        </h2>
        <ul className="lp-pain-list">
          {items.map((item) => (
            <li key={item.before} className="lp-pain-item">
              <span className="lp-pain-before">
                {item.before}
                <i className="lp-pain-strike" aria-hidden="true" />
              </span>
              <p>{item.after}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export interface Feature {
  title: string;
  text: string;
  icon: ReactNode;
  screen?: ReactNode;
  href?: string;
  tint?: "sage" | "sand" | "clay" | "lilac" | "mint" | "sky" | "ink";
  wide?: boolean;
}

/** Mosaico de recursos: cartões coloridos, alguns com tela recriada, entrando em cascata. */
export function FeatureMosaic({ label, title, intro, items, id }: {
  label: string;
  title: [string, string];
  intro: string;
  items: Feature[];
  id?: string;
}) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-head", { immediateRender: false, y: 50, autoAlpha: 0, duration: 1.1, ease: "expo.out", scrollTrigger: { trigger: ".lp-head", start: "top 85%" } });
        gsap.utils.toArray<HTMLElement>(".lp-feat").forEach((card, index) => {
          gsap.from(card, { immediateRender: false,
            y: 70,
            autoAlpha: 0,
            duration: 1.1,
            delay: (index % 3) * 0.08,
            ease: "expo.out",
            scrollTrigger: { trigger: card, start: "top 90%" },
          });
          const screen = card.querySelector(".lp-feat-screen");
          if (screen) gsap.from(screen, { immediateRender: false, y: 40, rotate: -1.5, duration: 1.4, ease: "expo.out", scrollTrigger: { trigger: card, start: "top 85%" } });
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  const spans = fillRows(items.map((item) => (item.wide ? 2 : 1)));
  return (
    <section ref={root} className="lp-feats lp-wrap" id={id} aria-labelledby={`${id ?? "lp-feats"}-title`}>
      <div className="lp-head">
        <div>
          <span className="lp-label">{label}</span>
          <h2 id={`${id ?? "lp-feats"}-title`}>
            {title[0]} <span className="lp-serif">{title[1]}</span>
          </h2>
        </div>
        <p>{intro}</p>
      </div>
      <div className="lp-feat-grid">
        {items.map((item, index) => {
          const body = (
            <>
              <span className="lp-feat-icon" aria-hidden="true">
                {item.icon}
              </span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
              {item.screen ? <div className="lp-feat-screen">{item.screen}</div> : null}
              {item.href ? (
                <span className="lp-feat-go" aria-hidden="true">
                  →
                </span>
              ) : null}
            </>
          );
          const className = cn("lp-feat", `is-${item.tint ?? "card"}`, `span-${spans[index]}`, item.screen && "has-screen");
          return item.href ? (
            <Link key={item.title} href={item.href} className={className}>
              {body}
            </Link>
          ) : (
            <article key={item.title} className={className}>
              {body}
            </article>
          );
        })}
      </div>
    </section>
  );
}

/** Faixa de foto em tela cheia com uma frase por cima; a foto se move devagar. */
export function PhotoBand({ photo, kicker, text }: { photo: Photo; kicker: string; text: [string, string] }) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.fromTo(".lp-band img", { yPercent: -10, scale: 1.15 }, { yPercent: 10, ease: "none", scrollTrigger: { trigger: root.current, start: "top bottom", end: "bottom top", scrub: true } });
        gsap.from(".lp-band-copy > *", { immediateRender: false, y: 50, autoAlpha: 0, duration: 1.1, stagger: 0.1, ease: "expo.out", scrollTrigger: { trigger: root.current, start: "top 70%" } });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <section ref={root} className="lp-wrap" aria-label={kicker}>
      <div className="lp-band">
        <Image src={photo.src} alt={photo.alt} fill sizes="100vw" quality={78} />
        <div className="lp-band-copy">
          <span className="lp-label">{kicker}</span>
          <p>
            {text[0]} <span className="lp-serif">{text[1]}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

export interface Step {
  title: string;
  text: string;
  screen: ReactNode;
  badge?: string;
}

/** Passo a passo: o texto rola e a tela do lado (um celular) troca a cada passo. */
export function StepStory({ label, title, intro, steps, id }: { label: string; title: [string, string]; intro: string; steps: Step[]; id?: string }) {
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  useGSAP(
    () => {
      gsap.utils.toArray<HTMLElement>(".lp-step").forEach((step, index) => {
        gsap.timeline({ scrollTrigger: { trigger: step, start: "top 60%", end: "bottom 60%", onToggle: (self) => self.isActive && setActive(index) } });
      });
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.utils.toArray<HTMLElement>(".lp-step").forEach((step) => {
          gsap.from(step.querySelectorAll("[data-reveal]"), { immediateRender: false, y: 30, autoAlpha: 0, duration: 0.9, stagger: 0.08, ease: "power3.out", scrollTrigger: { trigger: step, start: "top 75%" } });
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <section ref={root} className="lp-steps lp-wrap" id={id} aria-labelledby={`${id ?? "lp-steps"}-title`}>
      <div className="lp-head">
        <div>
          <span className="lp-label">{label}</span>
          <h2 id={`${id ?? "lp-steps"}-title`}>
            {title[0]} <span className="lp-serif">{title[1]}</span>
          </h2>
        </div>
        <p>{intro}</p>
      </div>
      <div className="lp-steps-grid">
        <ol className="lp-step-list">
          {steps.map((step, index) => (
            <li key={step.title} className={cn("lp-step", index === active && "is-on")}>
              <span className="lp-step-n" data-reveal>
                {String(index + 1).padStart(2, "0")}
                {step.badge ? <em>{step.badge}</em> : null}
              </span>
              <h3 data-reveal>{step.title}</h3>
              <p data-reveal>{step.text}</p>
              <div className="lp-step-inline">{step.screen}</div>
            </li>
          ))}
        </ol>
        <div className="lp-step-stage" aria-hidden="true">
          <div className="lp-step-sticky">
            <div className="lp-device">
              {steps.map((step, index) => (
                <div key={step.title} className={cn("lp-device-screen", index === active && "is-on")}>
                  {step.screen}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function FaqBlock({ title, items }: { title: [string, string]; items: Array<{ q: string; a: string }> }) {
  return (
    <section className="lp-mfaq lp-wrap" aria-labelledby="lp-mfaq-title">
      <h2 id="lp-mfaq-title">
        {title[0]} <span className="lp-serif">{title[1]}</span>
      </h2>
      <div>
        {items.map((item, index) => (
          <details key={item.q} open={index === 0}>
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
