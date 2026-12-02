"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";

import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import { BeforeAfter, FaqBlock, HeroBlock, PageShell } from "./blocks";
import { ScrollTopLink } from "./scroll-top-link";
import { LEVEL_LABELS, type ModuleSpec, ROLE_LABELS, type RoleKey } from "./types";

const TAB_SECONDS = 7;

function Hero({ spec }: { spec: ModuleSpec }) {
  return (
    <HeroBlock
      crumb={[["Módulos", "/modulos"], [spec.name]]}
      title={spec.title}
      lead={spec.lead}
      photo={spec.hero.photo}
      screen={spec.hero.screen}
      floats={spec.hero.floats}
      stats={spec.stats}
      secondary={[`Ver as ${spec.tabs.length} abas`, "#abas"]}
    />
  );
}

/** Faixa com as abas em loop, igual à faixa de módulos da página inicial. */
function TabMarquee({ spec }: { spec: ModuleSpec }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const loop = gsap.to(".lp-marquee-track", { xPercent: -50, duration: 34, ease: "none", repeat: -1 });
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
  const items = [...spec.tabs, ...spec.tabs];
  return (
    <div ref={root} className="lp-marquee" aria-hidden="true">
      <div className="lp-marquee-track">
        {items.map((tab, index) => (
          <Fragment key={`${tab.id}-${index}`}>
            <span className={index % 2 === 1 ? "lp-outline" : undefined}>{tab.label}</span>
            <i />
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** As abas: a lista à esquerda troca a tela recriada à direita; avança sozinha enquanto está na tela. */
function Tabs({ spec }: { spec: ModuleSpec }) {
  const root = useRef<HTMLElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.35 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!auto || !visible || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setActive((value) => (value + 1) % spec.tabs.length), TAB_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [active, auto, visible, spec.tabs.length]);

  // A tela nova entra em cascata: linhas, cartões e o cursor.
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const pane = screenRef.current?.querySelector(".lp-tab-pane.is-on");
        if (!pane) return;
        gsap.from(pane.querySelectorAll("[data-in]"), { y: 14, autoAlpha: 0, duration: 0.6, stagger: 0.05, ease: "power3.out" });
        gsap.fromTo(pane.querySelectorAll(".lp-x-cursor"), { x: 60, y: 40, autoAlpha: 0 }, { x: 0, y: 0, autoAlpha: 1, duration: 1, delay: 0.7, ease: "power2.out" });
        gsap.fromTo(pane.querySelectorAll(".lp-x-cursor"), { scale: 1 }, { scale: 0.82, duration: 0.15, yoyo: true, repeat: 1, delay: 1.75 });
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [active] },
  );

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-tab-btn", { immediateRender: false,
          x: -30,
          autoAlpha: 0,
          duration: 0.8,
          stagger: 0.06,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-tab-list", start: "top 80%" },
        });
        gsap.from(".lp-tab-screen", { immediateRender: false, y: 60, autoAlpha: 0, duration: 1.1, ease: "expo.out", scrollTrigger: { trigger: ".lp-tab-screen", start: "top 85%" } });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const tab = spec.tabs[active];
  return (
    <section ref={root} className="lp-tabsec lp-wrap" id="abas" aria-labelledby="lp-tabs-title">
      <div className="lp-head">
        <div>
          <span className="lp-label">As abas</span>
          <h2 id="lp-tabs-title">
            {spec.tabs.length} abas, <span className="lp-serif">um só fluxo.</span>
          </h2>
        </div>
        <p>Toque em uma aba para ver a tela. Sem tocar, elas passam sozinhas.</p>
      </div>
      <div className="lp-tab-grid">
        <div className="lp-tab-list" role="tablist" aria-label={`Abas de ${spec.name}`}>
          {spec.tabs.map((item, index) => (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-controls={`painel-${item.id}`}
              className="lp-tab-btn"
              onClick={() => {
                setAuto(false);
                setActive(index);
              }}
            >
              <span className="lp-tab-n">{String(index + 1).padStart(2, "0")}</span>
              <span className="lp-tab-t">
                {item.label}
                {item.isNew ? <em>Novo</em> : null}
              </span>
              <span className="lp-tab-d">{item.text}</span>
              {index === active && auto && visible ? (
                <span className="lp-tab-timer" style={{ animationDuration: `${TAB_SECONDS}s` }} aria-hidden="true" />
              ) : null}
            </button>
          ))}
        </div>
        <div className="lp-tab-screen" ref={screenRef}>
          {spec.tabs.map((item, index) => (
            <div
              key={item.id}
              id={`painel-${item.id}`}
              role="tabpanel"
              aria-labelledby={`tab-${item.id}`}
              hidden={index !== active}
              className={cn("lp-tab-pane", index === active && "is-on")}
            >
              <h3 className="lp-tab-title">{item.title}</h3>
              <div className="lp-tab-frame">{item.screen}</div>
            </div>
          ))}
          <ul className="lp-tab-points">
            {tab.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** Como o módulo conversa com os outros: linhas que se desenham com a rolagem. */
function Links({ spec }: { spec: ModuleSpec }) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-link-card", { immediateRender: false,
          y: 50,
          autoAlpha: 0,
          duration: 1,
          stagger: 0.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-links-grid", start: "top 80%" },
        });
        gsap.from(".lp-link-line", { immediateRender: false,
          scaleX: 0,
          transformOrigin: "left center",
          duration: 1.2,
          stagger: 0.1,
          ease: "power2.inOut",
          scrollTrigger: { trigger: ".lp-links-grid", start: "top 75%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <section ref={root} className="lp-links lp-wrap" aria-labelledby="lp-links-title">
      <div className="lp-links-hub">
        <span className="lp-label">Tudo ligado</span>
        <h2 id="lp-links-title">
          {spec.name} <span className="lp-serif">conversa com tudo.</span>
        </h2>
      </div>
      <div className="lp-links-grid">
        {spec.links.map((link) => (
          <Link key={link.slug} href={`/modulos/${link.slug}`} className="lp-link-card">
            <i className="lp-link-line" aria-hidden="true" />
            <b>{link.module}</b>
            <p>{link.text}</p>
            <span aria-hidden="true">→</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

const ROLES = Object.keys(ROLE_LABELS) as RoleKey[];

function Access({ spec }: { spec: ModuleSpec }) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-role", { immediateRender: false,
          y: 40,
          autoAlpha: 0,
          duration: 0.9,
          stagger: 0.07,
          ease: "power3.out",
          scrollTrigger: { trigger: ".lp-roles", start: "top 82%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <section ref={root} className="lp-dark lp-access" aria-labelledby="lp-access-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <div>
            <span className="lp-label">Permissões</span>
            <h2 id="lp-access-title">
              Cada pessoa vê <span className="lp-serif">o que precisa.</span>
            </h2>
          </div>
          <p className="lp-lead-dark">
            O acesso vem do cargo na clínica, e a clínica pode ajustar. O servidor confere cada pedido, não só o botão.
          </p>
        </div>
        <ul className="lp-roles">
          {ROLES.map((role) => {
            const access = spec.access[role];
            return (
              <li key={role} className={cn("lp-role", access.level === "none" && "is-off")}>
                <b>{ROLE_LABELS[role]}</b>
                <span className={cn("lp-role-level", `is-${access.level}`)}>{LEVEL_LABELS[access.level]}</span>
                <p>{access.text}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function NextModule({ spec }: { spec: ModuleSpec }) {
  if (!spec.next) return null;
  return (
    <section className="lp-wrap lp-next" aria-label="Próximo módulo">
      <ScrollTopLink href={`/modulos/${spec.next.slug}`} className="lp-next-link">
        <span className="lp-label">Próximo módulo</span>
        <span className="lp-next-name">
          {spec.next.name}
          <span className="lp-circle" aria-hidden="true">
            →
          </span>
        </span>
      </ScrollTopLink>
    </section>
  );
}

export function ModulePage({ spec }: { spec: ModuleSpec }) {
  return (
    <PageShell>
      <Hero spec={spec} />
      <TabMarquee spec={spec} />
      <BeforeAfter photo={spec.pains.photo} title={spec.pains.title} items={spec.pains.items} />
      <Tabs spec={spec} />
      <Links spec={spec} />
      <Access spec={spec} />
      <FaqBlock title={["Perguntas sobre", `${spec.name.toLowerCase()}.`]} items={spec.faq} />
      <NextModule spec={spec} />
    </PageShell>
  );
}
