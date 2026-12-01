"use client";

import { ChevronLeft, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";

import { LogoMark } from "@/components/brand/logo-mark";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";

import { AuthShowcase } from "./auth-showcase";

/**
 * Moldura das telas de acesso: formulário à esquerda e, em telas largas, um
 * painel com o sistema por dentro. As abas Entrar/Criar conta são rotas.
 */
export function AuthShell({
  active,
  loginHref = "/login",
  registerHref = "/register",
  showcase,
  children,
}: {
  active: "login" | "register";
  loginHref?: string;
  registerHref?: string;
  /** Substitui os cartões do painel (por exemplo, o resumo do plano escolhido). */
  showcase?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] bg-background text-foreground lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-3 lg:p-3">
      <div className="flex min-w-0 flex-col px-4 pb-6 pt-4 sm:px-8 lg:px-10 xl:px-12">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 rounded-xl text-[17px] font-semibold tracking-[-0.02em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label="Elo, ir para o site"
          >
            <span className="grid size-[34px] place-items-center rounded-[11px] bg-foreground text-background">
              <LogoMark className="h-[13px] w-5" />
            </span>
            Elo
          </Link>
          <div className="flex items-center gap-1.5">
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
              <span className="hidden sm:inline">Voltar ao site</span>
              <span className="sm:hidden">Site</span>
            </Link>
            {/* Os dois ícones vão no HTML e o CSS escolhe pelo tema: o servidor não
                sabe o tema do visitante, então nada aqui pode depender dele. */}
            <button
              type="button"
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label="Trocar tema claro/escuro"
              className="grid size-9 place-items-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
            >
              <Sun aria-hidden="true" className="hidden h-4 w-4 dark:block" />
              <Moon aria-hidden="true" className="h-4 w-4 dark:hidden" />
            </button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[420px] py-9 lg:my-auto">
          <SegmentedTabs
            ariaLabel="Acesso"
            value={active}
            className="grid w-full grid-cols-2 [&_a]:justify-center"
            items={[
              { id: "login", label: "Entrar", href: loginHref },
              { id: "register", label: "Criar conta", href: registerHref },
            ]}
          />
          <div className="motion-safe:animate-[auth-swap_0.5s_cubic-bezier(.2,.8,.2,1)_both]">{children}</div>
        </div>
      </div>

      <AuthShowcase>{showcase}</AuthShowcase>
    </main>
  );
}

/** Título com a palavra de destaque em serifada itálica, como na landing. */
export function AuthHeading({
  title,
  accent,
  description,
}: {
  title: string;
  accent: string;
  description?: React.ReactNode;
}) {
  return (
    <div className="mb-5 mt-7">
      <h1 className="text-[clamp(30px,4vw,38px)] font-medium leading-[1.05] tracking-[-0.035em]">
        {title} <em className="font-serif font-normal tracking-[-0.01em] text-primary">{accent}</em>
      </h1>
      {description && <p className="mt-2 max-w-[40ch] text-[14.5px] text-muted-foreground">{description}</p>}
    </div>
  );
}
