"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Activity } from "lucide-react";

import { Header } from "@/components/navigation/header";
import { EmailVerificationBanner } from "@/features/auth/components/email-verification-banner";
import { Sidebar } from "@/components/navigation/sidebar";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { LiaCompanion } from "@/features/assistant/companion/lia-companion";
import { useCompanionAvailable } from "@/features/assistant/companion/use-companion-available";
import { PlanReadOnlyNotice, PlanRestrictionListener } from "@/features/billing/plan-restriction";
import { SubscriptionAccessBanner } from "@/features/billing/subscription-access-banner";
import { MfaSetupGate } from "@/features/organizations/components/mfa-setup-gate";
import { needsMfaSetup } from "@/features/organizations/mfa-policy";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const {
    activeMembership,
    activeOrganization,
    isLoading: organizationLoading,
  } = useOrganization();
  const mfaSetupRequired = needsMfaSetup(activeMembership);
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const companion = useCompanionAvailable();
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (
      !authLoading &&
      !organizationLoading &&
      isAuthenticated &&
      !mfaSetupRequired &&
      (!activeOrganization || activeOrganization.onboarding_status !== "completed")
    ) {
      router.replace("/onboarding");
    }
  }, [
    activeOrganization,
    authLoading,
    isAuthenticated,
    mfaSetupRequired,
    organizationLoading,
    router,
  ]);

  if (authLoading || organizationLoading) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center gap-4 bg-background font-sans text-foreground">
        <div className="relative flex items-center justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary">
            <Activity className="h-6 w-6 animate-pulse text-primary-foreground" />
          </div>
        </div>
        <div className="z-10 flex flex-col items-center gap-1">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Carregando painel...
          </h2>
          <p className="text-xs text-muted-foreground">
            Validando sua organização e seu acesso
          </p>
        </div>
      </div>
    );
  }

  if (isAuthenticated && mfaSetupRequired) return <MfaSetupGate />;

  if (
    !isAuthenticated ||
    !activeOrganization ||
    activeOrganization.onboarding_status !== "completed"
  ) {
    return null;
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      <Sidebar mobileOpen={menuOpen} onMobileClose={closeMenu} />
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header onOpenMenu={() => setMenuOpen(true)} menuOpen={menuOpen} />
        <SubscriptionAccessBanner />
        <PlanRestrictionListener />
        <PlanReadOnlyNotice />
        <EmailVerificationBanner />
        <main className="z-10 flex-1 overflow-y-auto px-4 py-6 md:px-7 md:py-7">
          {/* Sem animação de saída: esperar a tela antiga sumir montava a nova duas vezes, e o
              que a pessoa abrisse nesse intervalo se perdia. */}
          <motion.div
            key={`${activeOrganization.id}:${pathname}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            // Com a Lia no canto, sobra espaço para rolar o fim da página acima dela.
            className={companion ? "min-h-full w-full pb-20" : "h-full w-full"}
          >
            {children}
          </motion.div>
        </main>
        {companion && <LiaCompanion key={activeOrganization.id} />}
      </div>
    </div>
  );
}
