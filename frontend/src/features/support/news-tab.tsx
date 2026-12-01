"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { SectionError, SectionSkeleton } from "@/features/settings/components/settings-ui";
import { cn } from "@/lib/utils";

import { useNews } from "./support";
import { groupByDay, type NewsItem } from "./support-rules";

const KIND: Record<NewsItem["kind"], { label: string; className: string }> = {
  new: { label: "Novo", className: "bg-success-soft text-success" },
  improved: { label: "Melhorado", className: "bg-info-soft text-info" },
  fixed: { label: "Corrigido", className: "bg-warning-soft text-warning" },
};

const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function NewsTab() {
  const news = useNews();
  const pathname = usePathname();
  if (news.isLoading) return <SectionSkeleton />;
  if (news.isError || !news.data) {
    return <SectionError message="Não foi possível carregar as novidades." onRetry={() => void news.refetch()} />;
  }
  return (
    <div className="grid gap-8">
      {groupByDay(news.data).map(({ day, items }) => (
        <section key={day} aria-labelledby={`news-${day}`} className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[11rem_minmax(0,1fr)]">
          <h2 id={`news-${day}`} className="text-sm text-muted-foreground md:pt-4">
            <time dateTime={day}>{dayLabel(day)}</time>
          </h2>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {items.map((item) => (
              <li key={item.slug} className="px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-medium">{item.title}</h3>
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", KIND[item.kind].className)}>{KIND[item.kind].label}</span>
                </div>
                <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">{item.text}</p>
                {item.article ? (
                  <Link href={`${pathname}?artigo=${item.article}`} className="mt-1.5 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                    Como usar <ArrowRight className="size-3.5" aria-hidden="true" />
                    <span className="sr-only">: {item.title}</span>
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
