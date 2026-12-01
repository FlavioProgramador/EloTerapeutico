"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, LifeBuoy, Lightbulb, Mail, MessageCircle, Sparkles } from "lucide-react";

import { LogoMark } from "@/components/brand/logo-mark";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { roleCan } from "@/features/organizations/capabilities";
import { SectionSkeleton } from "@/features/settings/components/settings-ui";
import { cn } from "@/lib/utils";

import { HelpTab } from "./help-tab";
import { IdeasTab } from "./ideas-tab";
import { NewsTab } from "./news-tab";
import { useHelp } from "./support";
import { resolveTab, whatsAppLink, type SupportTab } from "./support-rules";

const TABS: Array<{ id: SupportTab; label: string; icon: typeof LifeBuoy }> = [
  { id: "ajuda", label: "Ajuda", icon: LifeBuoy },
  { id: "novidades", label: "Novidades", icon: Sparkles },
  { id: "ideias", label: "Ideias", icon: Lightbulb },
];

const HEADINGS: Record<SupportTab, { title: string; text: string }> = {
  ajuda: { title: "Como podemos ajudar?", text: "Busque o que precisa resolver ou escolha um tema." },
  novidades: { title: "O que mudou no Elo", text: "Da mais recente para a mais antiga." },
  ideias: { title: "Ideias e pedidos", text: "Peça o que falta e vote no que ajudaria você." },
};

export function SupportPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = resolveTab(params.get("aba"));

  // O proxy barra quem não tem sessão; aqui, quem tem uma que expirou.
  React.useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace("/login?next=/suporte");
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <SectionSkeleton />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:px-6">
          <Link href={pathname} className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="grid size-9 place-items-center rounded-[10px] bg-foreground text-background">
              <LogoMark className="h-3.5 w-[22px]" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">
              Elo <span className="font-normal text-muted-foreground">Suporte</span>
            </span>
          </Link>
          <nav aria-label="Seções do suporte" className="order-last flex w-full gap-1 sm:order-none sm:ml-4 sm:w-auto">
            {TABS.map(({ id, label, icon: Icon }) => (
              <Link
                key={id}
                href={id === "ajuda" ? pathname : `${pathname}?aba=${id}`}
                aria-current={tab === id ? "page" : undefined}
                className={cn(
                  "inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none sm:px-3.5",
                  tab === id ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden="true" /> {label}
              </Link>
            ))}
          </nav>
          <Link
            href="/dashboard"
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Voltar ao sistema <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-8 md:px-6 md:py-10">
        {/* Dentro de um artigo ou tema, o título é o dele. */}
        <div className={cn(tab === "ajuda" && (params.get("artigo") || params.get("tema")) && "sr-only")}>
          <h1 className="text-[clamp(26px,4vw,36px)] font-semibold leading-tight tracking-tight">{HEADINGS[tab].title}</h1>
          <p className="mt-1.5 text-muted-foreground">{HEADINGS[tab].text}</p>
        </div>
        {tab === "ajuda" ? <HelpTab /> : tab === "novidades" ? <NewsTab /> : <IdeasTab />}
        <Contact />
      </main>
    </div>
  );
}

/** Quando nada resolveu: a Lia responde na hora, a equipe responde depois. */
function Contact() {
  const help = useHelp();
  const canUseLia = roleCan(useOrganization().activeMembership?.role, "assistant.use");
  const whatsapp = whatsAppLink(help.data?.contact.whatsapp ?? "");
  const email = help.data?.contact.email;
  const link =
    "inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-[13px] font-medium transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <section aria-labelledby="support-contact" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-primary/5 p-5">
      <div className="min-w-0 flex-1 basis-72">
        <h2 id="support-contact" className="text-base font-semibold">
          Não encontrou o que precisava?
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{canUseLia ? "A Lia responde na hora. " : ""}Ao falar com a equipe, não envie dados de pacientes.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canUseLia ? (
          <Link href="/dashboard/lia" className={link}>
            <Sparkles className="size-4" aria-hidden="true" /> Perguntar à Lia
          </Link>
        ) : null}
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={link}>
            <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
          </a>
        ) : null}
        {email ? (
          <a href={`mailto:${email}`} className={link}>
            <Mail className="size-4" aria-hidden="true" /> E-mail
          </a>
        ) : null}
      </div>
    </section>
  );
}
