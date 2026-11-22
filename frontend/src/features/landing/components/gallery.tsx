"use client";

import { useRef, type ReactNode } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

import { AgendaToday, EvolutionScreen, ReceivablesScreen, ReportScreen, VideoScreen } from "./mocks";

const SLIDES: Array<{ title: string; text: string; tint: string; screen: ReactNode }> = [
  { title: "Agenda", text: "O dia inteiro de relance, com quem confirmou e quem vem por vídeo.", tint: "lp-tint-sage", screen: <AgendaToday /> },
  { title: "Prontuário", text: "Evoluções, metas e anexos, criptografados e com trilha de acesso.", tint: "lp-tint-sand", screen: <EvolutionScreen /> },
  { title: "Financeiro", text: "A sessão realizada vira cobrança em um clique.", tint: "lp-tint-clay", screen: <ReceivablesScreen /> },
  { title: "Teleatendimento", text: "O paciente entra por um link, sem instalar nada.", tint: "lp-tint-ink", screen: <VideoScreen /> },
  { title: "Relatórios", text: "Atendimentos, faltas e receita para decidir com calma.", tint: "lp-tint-sky", screen: <ReportScreen /> },
];

const pad = (value: number) => String(value).padStart(2, "0");

/** Galeria fixa que corre na horizontal com a rolagem (desktop); no celular, rolagem lateral nativa. */
export function Gallery() {
  const root = useRef<HTMLElement>(null);
  const counter = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLElement>(null);

  const showProgress = (progress: number, current?: number) => {
    const index = current ?? Math.min(SLIDES.length, Math.floor(progress * SLIDES.length) + 1);
    if (counter.current) counter.current.textContent = `${pad(index)} / ${pad(SLIDES.length)}`;
    if (bar.current) bar.current.style.width = `${20 + progress * 80}%`;
  };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(max-width: 899px)", () => {
        const track = root.current?.querySelector<HTMLElement>(".lp-track");
        if (!track) return;
        const onScroll = () => {
          const [first, second] = Array.from(track.children) as HTMLElement[];
          const step = second && first ? second.offsetLeft - first.offsetLeft : track.clientWidth;
          const max = track.scrollWidth - track.clientWidth;
          const atEnd = track.scrollLeft >= max - 2;
          const index = atEnd ? SLIDES.length : Math.min(SLIDES.length, Math.round(track.scrollLeft / step) + 1);
          showProgress(max > 0 ? track.scrollLeft / max : 0, index);
        };
        track.addEventListener("scroll", onScroll, { passive: true });
        return () => track.removeEventListener("scroll", onScroll);
      });
      mm.add(`${MOTION_OK} and (min-width: 900px)`, () => {
        const track = root.current?.querySelector<HTMLElement>(".lp-track");
        if (!track) return;
        const distance = () => track.scrollWidth - window.innerWidth;
        gsap.from(".lp-gallery-head h2", {
          y: 50,
          autoAlpha: 0,
          duration: 1.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-gallery-head", start: "top 85%" },
        });
        gsap.to(track, {
          x: () => -distance(),
          ease: "none",
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: () => `+=${distance()}`,
            pin: true,
            scrub: 0.8,
            invalidateOnRefresh: true,
            onUpdate: (self) => showProgress(self.progress),
          },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-gallery" id="por-dentro" aria-labelledby="lp-gallery-title">
      <div className="lp-wrap lp-gallery-head">
        <h2 id="lp-gallery-title">
          Por dentro
          <br />
          do <span className="lp-serif">Elo</span>
        </h2>
        <div className="lp-counter lp-label" aria-hidden="true">
          <span ref={counter}>
            01 / {pad(SLIDES.length)}
          </span>
          <span className="lp-bar">
            <i ref={bar} />
          </span>
        </div>
      </div>
      <div className="lp-track">
        {SLIDES.map((slide) => (
          <figure key={slide.title} className="lp-slide">
            <div className={`lp-slide-frame ${slide.tint}`} aria-hidden="true">
              {slide.screen}
            </div>
            <figcaption>
              <b>{slide.title}</b>
              <span>{slide.text}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
