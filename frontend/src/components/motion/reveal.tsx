"use client";

import { useRef, type ReactNode } from "react";

import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Deslocamento vertical inicial, em pixels. */
  y?: number;
  delay?: number;
  /** Anima os filhos diretos em sequência em vez do bloco inteiro. */
  stagger?: number;
}

/**
 * Revela o conteúdo quando ele entra na viewport (GSAP + ScrollTrigger).
 *
 * O conteúdo é renderizado visível no servidor e só é animado no cliente
 * quando o usuário aceita movimento; sem JavaScript nada fica escondido.
 */
export function Reveal({
  children,
  className,
  y = 24,
  delay = 0,
  stagger,
}: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const element = ref.current;
      if (!element) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const targets = stagger ? Array.from(element.children) : element;
        gsap.from(targets, {
          autoAlpha: 0,
          y,
          duration: 0.8,
          delay,
          stagger,
          ease: "power3.out",
          scrollTrigger: { trigger: element, start: "top 85%", once: true },
        });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [y, delay, stagger] },
  );

  return (
    <div ref={ref} className={cn(className)}>
      {children}
    </div>
  );
}
