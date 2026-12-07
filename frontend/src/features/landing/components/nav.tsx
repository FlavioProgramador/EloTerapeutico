"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { gsap, prefersReducedMotion } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import { openPatientSheet } from "../patient-link";
import { Logo, LogoMark } from "./logo";

const LINKS = [
  ["Módulos", "/modulos"],
  ["Recursos", "/recursos"],
  ["Pacientes", "/para-pacientes"],
  ["Segurança", "/seguranca"],
  ["Planos", "/#planos"],
] as const;

/**
 * Transparente no topo; vira pílula com desfoque ao rolar, some ao descer e
 * volta ao subir. No celular abre um menu de tela cheia.
 */
export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 40);
      if (y > 400 && y > last + 4) setHidden(true);
      else if (y < last - 4) setHidden(false);
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.documentElement.style.overflow = "hidden";
    closeRef.current?.focus();
    if (!prefersReducedMotion() && overlayRef.current) {
      gsap.from(overlayRef.current.querySelectorAll("nav a, .lp-btn"), {
        yPercent: 60,
        autoAlpha: 0,
        duration: 0.7,
        stagger: 0.06,
        ease: "expo.out",
      });
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      openRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    openRef.current?.focus();
  };

  return (
    <>
      <header className={cn("lp-nav", scrolled && "is-scrolled", hidden && !open && "is-hidden")}>
        <div className="lp-nav-inner">
          <Logo />
          <nav className="lp-nav-links" aria-label="Páginas">
            {LINKS.map(([label, href]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="lp-nav-actions">
            <button type="button" className="lp-nav-patient" onClick={() => openPatientSheet()}>
              <i aria-hidden="true" />
              Sou paciente
            </button>
            <Link className="lp-nav-enter" href="/login">
              Entrar
            </Link>
            <Link className="lp-btn" href="/register">
              Começar grátis <span className="lp-btn-dot" aria-hidden="true" />
            </Link>
            <button
              ref={openRef}
              className="lp-menu-btn"
              type="button"
              aria-label="Abrir menu"
              aria-expanded={open}
              aria-controls="lp-menu"
              onClick={() => setOpen(true)}
            >
              <span aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div
        ref={overlayRef}
        id="lp-menu"
        className="lp-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        hidden={!open}
      >
        <div className="lp-overlay-top">
          <span className="lp-logo">
            <LogoMark />
            elo
          </span>
          <button ref={closeRef} className="lp-overlay-close" type="button" aria-label="Fechar menu" onClick={close}>
            <X aria-hidden="true" size={18} />
          </button>
        </div>
        <nav aria-label="Menu">
          {LINKS.map(([label, href]) => (
            <Link key={href} href={href} onClick={() => setOpen(false)}>
              {label}
            </Link>
          ))}
          <Link href="/login" onClick={() => setOpen(false)}>
            Entrar
          </Link>
          <button
            type="button"
            className="lp-overlay-patient"
            onClick={() => {
              setOpen(false);
              openPatientSheet();
            }}
          >
            Sou paciente
          </button>
        </nav>
        <Link className="lp-btn lp-btn-light" href="/register" onClick={() => setOpen(false)}>
          Começar 7 dias grátis <span className="lp-btn-dot" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}
