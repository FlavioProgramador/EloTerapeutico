"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LifeBuoy, Lightbulb, Mail, MessageCircle, Sparkles } from "lucide-react";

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

export function SupportPage() {
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = resolveTab(params.get("aba"));

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-6 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Suporte</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Tire uma dúvida, veja o que mudou e peça o que falta.</p>
        </div>
        <nav aria-label="Seções do suporte" className="inline-flex gap-0.5 rounded-full border border-border bg-secondary/50 p-[3px]">
          {TABS.map(({ id, label, icon: Icon }) => (
            <Link
              key={id}
              href={id === "ajuda" ? pathname : `${pathname}?aba=${id}`}
              scroll={false}
              aria-current={tab === id ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tab === id ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.12)]" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" /> {label}
            </Link>
          ))}
        </nav>
      </header>

      {tab === "ajuda" ? <HelpTab /> : tab === "novidades" ? <NewsTab /> : <IdeasTab />}
      <Contact />
    </div>
  );
}

/** Quando nada resolveu: a Lia responde na hora, a equipe responde depois. */
function Contact() {
  const help = useHelp();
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
        <p className="mt-0.5 text-sm text-muted-foreground">A Lia responde na hora. Ao falar com a equipe, não envie dados de pacientes.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/dashboard/lia" className={link}>
          <Sparkles className="size-4" aria-hidden="true" /> Perguntar à Lia
        </Link>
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
