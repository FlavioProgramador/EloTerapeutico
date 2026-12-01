"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarDays, ChevronRight, Compass, Search, Settings, ShieldCheck, Users, Wallet, type LucideIcon } from "lucide-react";

import { SectionError, SectionSkeleton } from "@/features/settings/components/settings-ui";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { useHelp, type HelpContent } from "./support";
import { searchArticles, type Article } from "./support-rules";

const ICONS: Record<string, LucideIcon> = {
  "primeiros-passos": Compass,
  agenda: CalendarDays,
  pacientes: Users,
  financeiro: Wallet,
  equipe: ShieldCheck,
  configuracoes: Settings,
};

export function HelpTab() {
  const help = useHelp();
  const params = useSearchParams();
  if (help.isLoading) return <SectionSkeleton />;
  if (help.isError || !help.data) {
    return <SectionError message="Não foi possível carregar a ajuda." onRetry={() => void help.refetch()} />;
  }
  const article = help.data.articles.find((item) => item.slug === params.get("artigo"));
  const category = help.data.categories.find((item) => item.slug === params.get("tema"));
  if (article) return <ArticleView key={article.slug} data={help.data} article={article} />;
  return <HelpHome data={help.data} category={category} />;
}

type Category = HelpContent["categories"][number];

function HelpHome({ data, category }: { data: HelpContent; category?: Category }) {
  const pathname = usePathname();
  const [query, setQuery] = React.useState("");
  const found = searchArticles(data.articles, query);
  const searching = query.trim().length > 0;

  return (
    <>
      <search>
        <label className="relative block">
          <span className="sr-only">Buscar na ajuda</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            maxLength={80}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="O que você quer fazer? Ex.: emitir recibo, marcar falta"
            className={cn(fieldControlClass, "h-14 rounded-2xl pl-12 text-base")}
          />
        </label>
        <p aria-live="polite" className="sr-only">
          {searching ? `${found.length} resultados` : ""}
        </p>
      </search>

      {searching ? (
        found.length ? (
          <ArticleList articles={found} />
        ) : (
          <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
            Nada com essas palavras. Tente um termo mais simples ou pergunte à Lia.
          </p>
        )
      ) : category ? (
        <section aria-labelledby="help-category" className="grid gap-3">
          <BackLink />
          <div>
            <h2 id="help-category" className="text-lg font-semibold">
              {category.title}
            </h2>
            <p className="text-sm text-muted-foreground">{category.description}</p>
          </div>
          <ArticleList articles={data.articles.filter((item) => item.category === category.slug)} />
        </section>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.categories.map((item) => {
              const Icon = ICONS[item.slug] ?? Compass;
              const count = data.articles.filter((row) => row.category === item.slug).length;
              return (
                <li key={item.slug}>
                  <Link
                    href={`${pathname}?tema=${item.slug}`}
                    className="group flex h-full gap-3.5 rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
                      <Icon className="size-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{item.title}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{item.description}</span>
                      <span className="mt-1.5 block text-xs text-primary">{count} artigos</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <section aria-labelledby="help-frequent" className="grid gap-3">
            <h2 id="help-frequent" className="text-base font-semibold">
              Mais procurados
            </h2>
            <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.categories.map((item) => (
                <div key={item.slug}>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">{item.title}</h3>
                  <ul className="mt-1.5">
                    {data.articles
                      .filter((row) => row.category === item.slug && row.frequent)
                      .map((row) => (
                        <li key={row.slug}>
                          <Link href={`${pathname}?artigo=${row.slug}`} className="block rounded-lg py-1.5 text-sm transition hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {row.title}
                          </Link>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}

function BackLink() {
  return (
    <Link href={usePathname()} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" /> Toda a ajuda
    </Link>
  );
}

function ArticleList({ articles }: { articles: Article[] }) {
  const pathname = usePathname();
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {articles.map((article) => (
        <li key={article.slug}>
          <Link
            href={`${pathname}?artigo=${article.slug}`}
            className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-secondary/50 focus-visible:bg-secondary focus-visible:outline-none sm:px-5"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{article.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{article.text}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ArticleView({ data, article }: { data: HelpContent; article: Article }) {
  const pathname = usePathname();
  const heading = React.useRef<HTMLHeadingElement>(null);
  // Quem usa leitor de tela ou teclado cai no começo do artigo.
  React.useEffect(() => heading.current?.focus(), []);
  const category = data.categories.find((item) => item.slug === article.category);
  const related = data.articles.filter((item) => item.category === article.category && item.slug !== article.slug).slice(0, 4);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <article className="grid content-start gap-4">
        <nav aria-label="Caminho" className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <Link href={pathname} className="hover:text-foreground">
            Ajuda
          </Link>
          <ChevronRight className="size-3.5" aria-hidden="true" />
          {category ? (
            <Link href={`${pathname}?tema=${category.slug}`} className="hover:text-foreground">
              {category.title}
            </Link>
          ) : null}
        </nav>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none sm:text-2xl">
          {article.title}
        </h2>
        <p className="max-w-[65ch] leading-relaxed text-foreground/90">{article.text}</p>
        {article.steps.length ? (
          <ol className="grid max-w-[65ch] gap-3">
            {article.steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-[13px] font-semibold text-primary" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {article.href && !article.href.startsWith(pathname) ? (
          <Link
            href={article.href}
            className="inline-flex h-10 w-fit items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ir para a tela <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </article>
      {related.length ? (
        <aside aria-labelledby="help-related" className="h-fit rounded-2xl border border-border bg-card p-4">
          <h3 id="help-related" className="text-sm font-medium">
            Veja também
          </h3>
          <ul className="mt-1.5">
            {related.map((item) => (
              <li key={item.slug}>
                <Link href={`${pathname}?artigo=${item.slug}`} className="block py-1.5 text-sm text-muted-foreground transition hover:text-primary">
                  {item.title}
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      ) : null}
    </div>
  );
}
