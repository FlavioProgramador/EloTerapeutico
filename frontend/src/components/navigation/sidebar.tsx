"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  CalendarDays,
  ChartLine,
  ChevronLeft,
  ClipboardList,
  CreditCard,
  FileText,
  House,
  CircleHelp,
  LogOut,
  MessageSquare,
  Settings,
  Users,
  Wallet,
  X,
} from "lucide-react";

import { LogoMark } from "@/components/brand/logo-mark";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { roleCan, type Capability } from "@/features/organizations/capabilities";
import { useDashboardOverview } from "@/features/dashboard/overview/use-overview";
import { membershipRoleLabels } from "@/features/organizations/types";
import { AccountAvatar } from "@/features/settings/components/account-avatar";
import { cn } from "@/lib/utils";

interface SidebarProps {
  className?: string;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

type BadgeKey = "today" | "patients" | "overdue";

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Capacidade do papel na equipe para ver o item (o backend valida de novo). */
  capability?: Capability;
  badge?: BadgeKey;
}

const GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Consultório",
    items: [
      { name: "Visão geral", href: "/dashboard", icon: House },
      { name: "Agenda", href: "/dashboard/agenda", icon: CalendarDays, badge: "today", capability: "scheduling.view" },
      { name: "Pacientes", href: "/dashboard/patients", icon: Users, badge: "patients", capability: "patients.view" },
      {
        name: "Documentos",
        href: "/dashboard/documentos",
        icon: FileText,
        capability: "documents.view",
      },
      {
        name: "Formulários",
        href: "/dashboard/formularios",
        icon: ClipboardList,
        capability: "forms.view",
      },
      { name: "Financeiro", href: "/dashboard/financeiro", icon: Wallet, badge: "overdue", capability: "finances.view" },
      { name: "Relatórios", href: "/dashboard?view=reports", icon: ChartLine, capability: "reports.view" },
      { name: "Comunicações", href: "/dashboard/comunicacoes", icon: MessageSquare, capability: "communications.view" },
    ],
  },
  {
    label: "Conta",
    items: [
      { name: "Assinatura", href: "/dashboard/assinatura", icon: CreditCard, capability: "organization.manage_billing" },
      { name: "Configurações", href: "/dashboard/configuracoes", icon: Settings },
    ],
  },
];

const COLLAPSED_KEY = "sidebar-collapsed";

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

export function Sidebar({ className, mobileOpen = false, onMobileClose }: SidebarProps) {
  // O layout do painel só monta o menu no cliente (depois da autenticação),
  // então ler a preferência na inicialização não causa diferença de hidratação.
  const [isCollapsed, setIsCollapsed] = useState(
    () => typeof window !== "undefined" && readCollapsed(),
  );
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  const { activeOrganization, activeMembership } = useOrganization();
  const overview = useDashboardOverview(30).data;

  // Fecha a gaveta do celular ao navegar.
  useEffect(() => {
    onMobileClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const toggleCollapsed = () => {
    setIsCollapsed((current) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, String(!current));
      } catch {
        // Sem armazenamento local: a preferência vale só nesta visita.
      }
      return !current;
    });
  };

  const badges: Record<BadgeKey, { text: string; alert?: boolean } | null> = {
    today: overview?.agenda?.today.total ? { text: `${overview.agenda.today.total} hoje` } : null,
    patients: overview?.plan ? { text: String(overview.plan.patients) } : null,
    overdue: overview?.finances?.overdue.count
      ? { text: String(overview.finances.overdue.count), alert: true }
      : null,
  };
  const plan = overview?.plan;
  const planRatio = plan?.max_patients ? Math.min(1, plan.patients / plan.max_patients) : null;

  const displayName = user?.full_name?.trim() || "Usuário";
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  const roleLabel = activeMembership ? membershipRoleLabels[activeMembership.role] : "Terapeuta";
  const collapsed = isCollapsed && !mobileOpen;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onMobileClose}
        className={cn(
          "fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px] transition-opacity duration-300 md:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        aria-label="Menu lateral"
        className={cn(
          "z-50 flex h-screen shrink-0 flex-col gap-5 border-r border-sidebar-border bg-sidebar px-3 py-4 text-sidebar-foreground",
          "fixed inset-y-0 left-0 w-[272px] shadow-2xl transition-transform duration-300 ease-out md:sticky md:top-0 md:translate-x-0 md:shadow-none",
          "md:transition-[width] md:duration-300",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          collapsed ? "md:w-[76px]" : "md:w-[248px]",
          className,
        )}
      >
        <div className={cn("flex min-h-10 items-center gap-2.5 px-1.5", collapsed && "flex-col gap-3")}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-foreground text-background">
            <LogoMark className="h-3.5 w-[22px]" />
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[15px] font-semibold tracking-tight">Elo</span>
              <span className="block truncate text-xs text-sidebar-muted">
                {activeOrganization?.name ?? "Consultório"}
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            className={cn(
              "hidden h-7 w-7 shrink-0 place-items-center rounded-lg text-sidebar-muted transition hover:bg-sidebar-surface hover:text-sidebar-foreground md:grid",
              collapsed && "rotate-180",
            )}
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            aria-expanded={!collapsed}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onMobileClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-sidebar-muted hover:bg-sidebar-surface md:hidden"
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="-mx-1 flex-1 space-y-5 overflow-y-auto px-1">
          {GROUPS.map((group) => {
            const allowed = group.items.filter(
              (item) => !item.capability || roleCan(activeMembership?.role, item.capability),
            );
            if (!allowed.length) return null;
            return (
              <nav key={group.label} aria-label={group.label} className="grid gap-0.5">
                {!collapsed && (
                  <p className="px-2.5 pb-1.5 text-xs uppercase tracking-[0.12em] text-sidebar-muted">
                    {group.label}
                  </p>
                )}
                {allowed.map((item) => {
                  const Icon = item.icon;
                  const reportsActive =
                    item.href.includes("view=reports") &&
                    pathname === "/dashboard" &&
                    searchParams.get("view") === "reports";
                  const isActive =
                    reportsActive ||
                    (pathname === item.href && !(item.href === "/dashboard" && searchParams.get("view"))) ||
                    (item.href !== "/dashboard" &&
                      !item.href.includes("?") &&
                      pathname?.startsWith(`${item.href}/`));
                  const badge = item.badge ? badges[item.badge] : null;
                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      title={collapsed ? item.name : undefined}
                      className={cn(
                        "group relative flex h-[38px] items-center gap-[11px] rounded-[10px] px-2.5 text-sm transition-colors duration-200",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isActive
                          ? "text-sidebar-foreground"
                          : "text-sidebar-muted hover:bg-sidebar-surface/60 hover:text-sidebar-foreground",
                        collapsed && "justify-center px-0",
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active"
                          className="absolute inset-0 rounded-[10px] border border-sidebar-border bg-sidebar-surface shadow-[0_1px_0_rgba(0,0,0,0.03),0_10px_24px_-18px_rgba(0,0,0,0.35)]"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        />
                      )}
                      <Icon
                        className={cn(
                          "relative h-[18px] w-[18px] shrink-0",
                          isActive && "text-sidebar-active",
                        )}
                      />
                      {!collapsed && <span className="relative truncate">{item.name}</span>}
                      {!collapsed && badge && (
                        <span
                          className={cn(
                            "relative ml-auto rounded-full px-[7px] py-px font-mono text-xs",
                            badge.alert
                              ? "bg-danger-soft text-danger"
                              : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {badge.text}
                        </span>
                      )}
                      {collapsed && badge?.alert && (
                        <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-danger" />
                      )}
                    </Link>
                  );
                })}
              </nav>
            );
          })}
        </div>

        <div className="grid gap-2.5">
          {!collapsed && plan && planRatio !== null && roleCan(activeMembership?.role, "organization.manage_billing") && (
            <div className="rounded-xl border border-sidebar-border bg-sidebar-surface p-3">
              <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
                <span className="text-[13px] font-medium">Pacientes</span>
                <span className="font-mono text-xs text-sidebar-muted">
                  {plan.patients} / {plan.max_patients}
                </span>
              </div>
              <div className="my-2.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                <motion.div
                  className={cn("h-full rounded-full", planRatio >= 0.8 ? "bg-warning" : "bg-brand")}
                  initial={{ width: 0 }}
                  animate={{ width: `${planRatio * 100}%` }}
                  transition={{ duration: 1.1, ease: [0.2, 0.8, 0.2, 1] }}
                />
              </div>
              <p className="text-xs text-sidebar-muted">
                Plano {plan.name}.{" "}
                <Link href="/dashboard/assinatura" className="font-medium text-primary hover:underline">
                  Ver planos
                </Link>
              </p>
            </div>
          )}
          <div className={cn("flex items-center gap-2.5 p-1.5", collapsed && "flex-col")}>
            <Link
              href="/dashboard/configuracoes?tab=perfil"
              className="grid h-[34px] w-[34px] shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft text-[13px] font-semibold text-primary"
              title={collapsed ? displayName : undefined}
              aria-label="Abrir meu perfil"
            >
              <AccountAvatar fallback={initials} />
            </Link>
            {!collapsed && (
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[13px] font-medium">{displayName}</span>
                <span className="block truncate text-xs text-sidebar-muted">{roleLabel}</span>
              </span>
            )}
            {/* No celular o topo não tem espaço para o ícone. */}
            <a
              href="/suporte"
              target="_blank"
              rel="noopener"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sidebar-muted transition hover:bg-sidebar-surface hover:text-sidebar-foreground sm:hidden"
              aria-label="Suporte (abre em outra página)"
            >
              <CircleHelp className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={logout}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sidebar-muted transition hover:bg-danger-soft hover:text-danger"
              aria-label="Sair"
              title="Sair"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
