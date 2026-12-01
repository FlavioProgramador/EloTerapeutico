"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { ChevronRight, CircleHelp, Menu, Moon, Plus, Search, Sun } from "lucide-react";

import { useOrganization } from "@/contexts/organization";
import { NotificationBell } from "@/features/communications/notification-bell";
import { OrganizationSwitcher } from "@/features/organizations/components/organization-switcher";
import { LiaLogo } from "@/components/brand/lia-logo";
import { roleCan } from "@/features/organizations/capabilities";
import { cn } from "@/lib/utils";

interface HeaderProps {
  className?: string;
  onOpenMenu?: () => void;
  menuOpen?: boolean;
}

const TITLES: Array<[prefix: string, title: string]> = [
  ["/dashboard/agenda", "Agenda"],
  ["/dashboard/patients", "Pacientes"],
  ["/dashboard/records", "Prontuários"],
  ["/dashboard/documentos", "Documentos"],
  ["/dashboard/formularios", "Formulários"],
  ["/dashboard/financeiro", "Financeiro"],
  ["/dashboard/comunicacoes", "Comunicações"],
  ["/dashboard/lia", "Lia · assistente"],
  ["/dashboard/notificacoes", "Notificações"],
  ["/dashboard/assinatura", "Assinatura"],
  ["/dashboard/configuracoes", "Configurações"],
];

function pageTitle(pathname: string, view: string | null) {
  if (pathname === "/dashboard") return view === "reports" ? "Relatórios" : "Visão geral";
  return TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? "Painel";
}

export function Header({ className, onOpenMenu, menuOpen = false }: HeaderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { organizations, activeMembership } = useOrganization();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  // "/" leva à busca, como em boa parte dos sistemas de gestão.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isDark = resolvedTheme === "dark";
  // Atalho visual apenas; o backend continua validando scheduling.manage.
  const canSchedule =
    !activeMembership ||
    ["owner", "admin", "therapist", "receptionist"].includes(activeMembership.role);
  const canUseLia = roleCan(activeMembership?.role, "assistant.use");
  const onLia = pathname.startsWith("/dashboard/lia");

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const term = query.trim();
    router.push(term ? `/dashboard/patients?search=${encodeURIComponent(term)}` : "/dashboard/patients");
  };

  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-md md:px-7",
        className,
      )}
    >
      <button
        type="button"
        onClick={onOpenMenu}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border bg-card md:hidden"
        aria-label="Abrir menu"
        aria-expanded={menuOpen}
      >
        <Menu className="h-[17px] w-[17px]" />
      </button>

      <nav aria-label="Você está em" className="hidden min-w-0 items-center gap-2 text-sm sm:flex">
        <Link href="/dashboard" className="text-muted-foreground transition hover:text-foreground">
          Elo
        </Link>
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="truncate font-medium text-foreground" aria-current="page">
          {pageTitle(pathname, searchParams.get("view"))}
        </span>
      </nav>

      {organizations.length > 1 && (
        <div className="ml-2 hidden lg:block">
          <OrganizationSwitcher />
        </div>
      )}

      <form role="search" onSubmit={submitSearch} className="relative ml-auto min-w-0 flex-1 sm:max-w-[420px]">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar paciente"
          aria-label="Buscar paciente pelo nome"
          className="h-10 w-full rounded-full border border-border bg-card pl-10 pr-10 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-4 focus:ring-brand/15"
        />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-secondary px-1.5 font-mono text-xs text-muted-foreground sm:block">
          /
        </kbd>
      </form>

      {canUseLia && (
        <Link
          href="/dashboard/lia"
          aria-label="Lia, assistente de escrita"
          aria-current={onLia ? "page" : undefined}
          title="Lia, assistente de escrita"
          className={cn(
            "group inline-flex h-10 shrink-0 items-center gap-2 rounded-full border bg-card pl-1.5 pr-3.5 text-sm font-medium transition hover:bg-secondary max-sm:w-10 max-sm:justify-center max-sm:px-0",
            onLia ? "border-primary/50 bg-primary-soft/60 text-foreground" : "border-border text-foreground",
          )}
        >
          <LiaLogo className="size-7" animated={false} />
          <span className="max-sm:hidden">Lia</span>
        </Link>
      )}

      <a
        href="/suporte"
        target="_blank"
        rel="noopener"
        className="hidden h-10 w-10 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid"
        aria-label="Suporte (abre em outra página)"
        title="Suporte"
      >
        <CircleHelp className="h-[17px] w-[17px]" />
      </a>

      <button
        type="button"
        onClick={() => setTheme(isDark ? "light" : "dark")}
        className="hidden h-10 w-10 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground transition hover:bg-secondary sm:grid"
        aria-label={isDark ? "Ativar tema claro" : "Ativar tema escuro"}
        title={isDark ? "Ativar tema claro" : "Ativar tema escuro"}
      >
        {mounted && (isDark ? <Sun className="h-[17px] w-[17px]" /> : <Moon className="h-[17px] w-[17px]" />)}
      </button>

      <NotificationBell />

      {canSchedule && (
        <Link
          href="/dashboard/agenda?nova=1"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-foreground px-4 text-sm font-medium text-background transition hover:opacity-90 active:scale-[0.98] max-sm:w-10 max-sm:justify-center max-sm:px-0"
          aria-label="Nova sessão"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          <span className="max-sm:hidden">Nova sessão</span>
        </Link>
      )}
    </header>
  );
}
