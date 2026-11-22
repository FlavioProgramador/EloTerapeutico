"use client";

import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { useEffect, type ReactNode } from "react";

import { gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/motion/gsap";

interface SmoothScrollProps {
  children: ReactNode;
}

/**
 * Rolagem suave com Lenis, sincronizada com o ScrollTrigger do GSAP.
 *
 * Use em páginas de conteúdo (landing, páginas públicas). Evite nas telas do
 * dashboard: elas têm painéis com rolagem própria, formulários longos e uso
 * clínico em que a rolagem nativa é mais previsível.
 *
 * Fica desligada quando o sistema pede movimento reduzido.
 */
export function SmoothScroll({ children }: SmoothScrollProps) {
  useEffect(() => {
    if (prefersReducedMotion()) return undefined;

    const lenis = new Lenis({
      duration: 1.1,
      smoothWheel: true,
      // Toque continua nativo: rolagem suave em celular costuma piorar a sensação.
      syncTouch: false,
      anchors: true,
    });

    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy();
    };
  }, []);

  return <>{children}</>;
}
