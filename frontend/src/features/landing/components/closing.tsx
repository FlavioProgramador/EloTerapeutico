"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

import { openPatientSheet } from "../patient-link";
import { Logo } from "./logo";
import { HERO_PHOTO } from "./mocks";

const FOOTER_COLUMNS = [
  { title: "Produto", links: [["Módulos", "/modulos"], ["Recursos", "/recursos"], ["Para pacientes", "/para-pacientes"], ["Segurança", "/seguranca"], ["Planos", "/#planos"]] },
  { title: "Conta", links: [["Entrar", "/login"], ["Criar conta", "/register"], ["Recuperar senha", "/forgot-password"]] },
  { title: "Legal", links: [["Termos de uso", "/termos-de-uso"], ["Privacidade", "/politica-de-privacidade"]] },
] as const;

export function Closing() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-final-copy h2", {
          y: 50,
          autoAlpha: 0,
          duration: 1.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-final-card", start: "top 80%" },
        });
        gsap.fromTo(
          ".lp-final-photo-inner",
          { yPercent: -5 },
          {
            yPercent: 5,
            ease: "none",
            scrollTrigger: { trigger: ".lp-final-card", start: "top bottom", end: "bottom top", scrub: true },
          },
        );
        gsap.from(".lp-footer-word", {
          yPercent: 40,
          autoAlpha: 0,
          duration: 1.4,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-footer-word", start: "top 95%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <div ref={root}>
      <section className="lp-final lp-wrap" aria-labelledby="lp-final-title">
        <div className="lp-final-card">
          <div className="lp-final-copy">
            <div>
              <span className="lp-label">Comece hoje</span>
              <h2 id="lp-final-title">
                Vamos cuidar do próximo <span className="lp-serif">passo.</span>
              </h2>
            </div>
            <div>
              <p>Crie a conta, cadastre o primeiro paciente e marque a próxima sessão em poucos minutos.</p>
              <div className="lp-final-actions">
                <Link className="lp-btn lp-btn-light" href="/register">
                  Começar 7 dias grátis <span className="lp-btn-dot" aria-hidden="true" />
                </Link>
                <Link className="lp-btn lp-btn-outline-light" href="/login">
                  Já tenho conta
                </Link>
              </div>
            </div>
          </div>
          <figure className="lp-final-photo">
            <div className="lp-final-photo-inner">
              <Image
                src={HERO_PHOTO}
                alt="Casal de idosos sorrindo durante uma chamada de vídeo"
                fill
                sizes="(min-width: 1024px) 50vw, 100vw"
              />
            </div>
            <figcaption className="lp-serif">Do primeiro contato à alta.</figcaption>
          </figure>
        </div>
      </section>

      <footer className="lp-footer lp-wrap">
        <div className="lp-footer-grid">
          <div>
            <Logo />
            <p>Gestão de consultório para psicólogos e terapeutas: agenda, prontuário, documentos e financeiro no mesmo lugar.</p>
          </div>
          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h3 className="lp-label">{column.title}</h3>
              <ul>
                {column.links.map(([label, href]) => (
                  <li key={label}>
                    {href.startsWith("#") ? <a href={href}>{label}</a> : <Link href={href}>{label}</Link>}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <nav aria-label="Pacientes">
            <h3 className="lp-label">Pacientes</h3>
            <ul>
              <li>
                <Link href="/#pacientes">Sou paciente</Link>
              </li>
              <li>
                <button type="button" className="lp-footer-link" onClick={() => openPatientSheet()}>
                  Tenho um link
                </button>
              </li>
              <li>
                <button type="button" className="lp-footer-link" onClick={() => openPatientSheet({ faq: true })}>
                  Não recebi o link
                </button>
              </li>
            </ul>
          </nav>
        </div>
        <p className="lp-footer-word" aria-hidden="true">
          elo
        </p>
        <div className="lp-footer-bottom">
          <span>© {new Date().getFullYear()} Elo Terapêutico</span>
          <span>Feito com a LGPD e o sigilo profissional em mente.</span>
        </div>
      </footer>
    </div>
  );
}
