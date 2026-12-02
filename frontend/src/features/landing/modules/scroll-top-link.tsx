"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";

import { gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/motion/gsap";

interface ScrollTopLinkProps {
  href: string;
  className?: string;
  children: ReactNode;
}

/**
 * Link que sobe a página rapidamente antes de abrir a próxima, para a pessoa
 * chegar ao topo da página nova sem um salto seco. Clique com Ctrl/Cmd (nova
 * aba) e movimento reduzido seguem o comportamento normal do link.
 */
export function ScrollTopLink({ href, className, children }: ScrollTopLinkProps) {
  const router = useRouter();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (prefersReducedMotion() || window.scrollY < 8) return;
    event.preventDefault();
    const state = { y: window.scrollY };
    gsap.to(state, {
      y: 0,
      duration: 0.75,
      ease: "power3.inOut",
      onUpdate: () => window.scrollTo({ top: state.y, behavior: "instant" }),
      onComplete: () => {
        window.scrollTo({ top: 0, behavior: "instant" });
        // Atualiza a rolagem que o ScrollTrigger tem guardada antes de trocar de página.
        window.dispatchEvent(new Event("scroll"));
        ScrollTrigger.clearScrollMemory();
        router.push(href);
      },
    });
  }

  return (
    <Link href={href} className={className} onClick={handleClick}>
      {children}
    </Link>
  );
}
