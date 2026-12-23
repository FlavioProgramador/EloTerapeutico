import Link from "next/link";
import type { ReactNode, Ref } from "react";

import { LogoMark } from "@/components/brand/logo-mark";
import { cn } from "@/lib/utils";

/**
 * Peças visuais das telas de erro e de página não encontrada. Sem hooks: a 404
 * da raiz vai junto com todas as páginas e não deve levar JavaScript a mais.
 */

/** Os dois anéis da marca separados: o elo que se soltou. */
function LooseRings() {
  return (
    <svg
      viewBox="0 0 48 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      aria-hidden="true"
      className="h-6 w-auto text-primary"
    >
      <rect x="1.2" y="1.2" width="19" height="17.6" rx="8.8" />
      <rect x="27.8" y="1.2" width="19" height="17.6" rx="8.8" />
    </svg>
  );
}

/** Mensagem centralizada: o que houve, o que fazer e as ações. */
export function PageMessage({
  title,
  description,
  actions,
  role,
  headingRef,
}: {
  title: ReactNode;
  description: string;
  actions: ReactNode;
  /** "alert" nas falhas; a 404 é uma página comum e não precisa. */
  role?: "alert";
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <section role={role} className="flex w-full max-w-md flex-col items-center py-10 text-center">
      <LooseRings />
      {/* O foco vai para o título por código; ele não é um controle, então não mostra contorno. */}
      <h1
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        className="mt-6 text-2xl font-medium tracking-tight outline-none! [text-wrap:balance] sm:text-3xl"
      >
        {title}
      </h1>
      <p className="mt-3 text-base text-muted-foreground [text-wrap:pretty]">{description}</p>
      <div className="mt-7 flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
        {actions}
      </div>
    </section>
  );
}

/** Link com a aparência do Button (md) e altura confortável para toque. */
export function ActionLink({
  href,
  variant = "primary",
  children,
}: {
  href: string;
  variant?: "primary" | "secondary";
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-medium transition",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        variant === "primary"
          ? "bg-foreground text-background hover:opacity-90"
          : "border border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {children}
    </Link>
  );
}

/** Página inteira com a marca no topo, para quando não há menu em volta. */
export function FullPageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pb-16 pt-4 text-foreground sm:px-8">
      <header>
        <Link
          href="/"
          aria-label="Elo, ir para o site"
          className="inline-flex items-center gap-2.5 rounded-xl text-lg font-semibold tracking-tight"
        >
          <span className="grid size-9 place-items-center rounded-xl bg-foreground text-background">
            <LogoMark className="h-3.5 w-auto" />
          </span>
          Elo
        </Link>
      </header>
      <main className="grid flex-1 place-items-center">{children}</main>
    </div>
  );
}
