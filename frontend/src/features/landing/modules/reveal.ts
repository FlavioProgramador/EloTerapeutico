"use client";

import { type RefObject, useEffect } from "react";

import { gsap, prefersReducedMotion } from "@/lib/motion/gsap";

/**
 * Entrada em cascata que nunca deixa nada invisível: os itens ficam visíveis
 * por padrão e só animam quando o grupo entra na tela. Se o observador não
 * disparar, o conteúdo continua lá.
 */
export function useRevealOnView(root: RefObject<HTMLElement | null>, group: string, items: string) {
  useEffect(() => {
    const node = root.current?.querySelector(group);
    if (!node || prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    const targets = node.querySelectorAll(items);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        gsap.fromTo(
          targets,
          { y: 60, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 1, stagger: 0.07, ease: "expo.out", clearProps: "transform,opacity,visibility" },
        );
      },
      { threshold: 0.12 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [root, group, items]);
}
