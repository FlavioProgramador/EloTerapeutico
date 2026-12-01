"use client";

/**
 * Ponto único de entrada do GSAP no app.
 *
 * Importe `gsap`, `ScrollTrigger` e `useGSAP` daqui para que os plugins sejam
 * registrados uma única vez. `useGSAP` reverte animações automaticamente no
 * unmount, evitando vazamentos entre rotas do App Router.
 */
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Media query usada em `gsap.matchMedia()` para respeitar acessibilidade. */
export const MOTION_OK = "(prefers-reduced-motion: no-preference)";
export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.(REDUCED_MOTION).matches)
  );
}

export { gsap, ScrollTrigger, useGSAP };
