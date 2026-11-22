"use client";

import { Search } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import type { OverviewActivity } from "../overview/types";
import { Card, CardHeader, Pill, type Tone } from "./primitives";

const AREAS: Record<OverviewActivity["area"], string> = {
  scheduling: "Agenda",
  finances: "Financeiro",
  forms: "Formulários",
};

const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

function describe(item: OverviewActivity, formatMoney: (value: number) => string) {
  if (item.kind === "payment") {
    const amount = item.amount ? formatMoney(Number(item.amount)) : "";
    return {
      title: item.status === "partial" ? "Pagamento parcial" : "Pagamento confirmado",
      detail: [item.detail, amount].filter(Boolean).join(" · "),
      pill: { tone: "good" as Tone, label: item.status === "partial" ? "Parcial" : "Pago" },
    };
  }
  if (item.kind === "form") {
    return { title: "Formulário respondido", detail: item.detail, pill: { tone: "brand" as Tone, label: "Novo" } };
  }
  const session = item.detail ? new Date(item.detail) : null;
  const when = session ? `Sessão de ${dayMonth.format(session)}, ${time.format(session)}` : "";
  if (item.status === "missed") return { title: "Falta registrada", detail: when, pill: { tone: "bad" as Tone, label: "Falta" } };
  if (item.status === "cancelled") return { title: "Sessão cancelada", detail: when, pill: { tone: "neutral" as Tone, label: "Cancelada" } };
  return { title: "Sessão realizada", detail: when, pill: { tone: "good" as Tone, label: "Realizada" } };
}

function whenLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return time.format(date);
  if (date.toDateString() === yesterday.toDateString()) return `ontem, ${time.format(date)}`;
  return `${dayMonth.format(date)}, ${time.format(date)}`;
}

export function ActivityFeed({
  items,
  formatMoney,
}: {
  items: OverviewActivity[];
  formatMoney: (value: number) => string;
}) {
  const titleId = useId();
  const searchId = useId();
  const [area, setArea] = useState<OverviewActivity["area"] | "all">("all");
  const [query, setQuery] = useState("");
  const areas = useMemo(() => Array.from(new Set(items.map((item) => item.area))), [items]);

  const rows = items
    .map((item) => ({ item, ...describe(item, formatMoney) }))
    .filter(({ item, title, detail }) => {
      if (area !== "all" && item.area !== area) return false;
      const term = query.trim().toLowerCase();
      return !term || `${title} ${detail} ${item.subject} ${AREAS[item.area]}`.toLowerCase().includes(term);
    });

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader
        titleId={titleId}
        title="Atividade recente"
        description="O que mudou no consultório nos últimos 7 dias"
        action={
          items.length > 0 ? (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
              <label htmlFor={searchId} className="relative basis-full sm:basis-auto">
                <span className="sr-only">Filtrar atividade</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filtrar atividade"
                  className="h-[34px] w-full rounded-[10px] border border-border bg-card pl-8 pr-2.5 text-[13px] outline-none focus:border-brand sm:w-[210px]"
                />
              </label>
              {areas.length > 1 && (
                <div role="group" aria-label="Filtrar por área" className="flex flex-wrap gap-1.5">
                  {(["all", ...areas] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={area === value}
                      onClick={() => setArea(value)}
                      className={cn(
                        "h-[34px] rounded-[10px] border px-3 text-[13px] transition",
                        area === value
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {value === "all" ? "Tudo" : AREAS[value]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : undefined
        }
      />
      <div className="overflow-x-auto px-5 pb-2 pt-3">
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhuma atividade nos últimos 7 dias.
          </p>
        ) : (
          <table className="w-full min-w-[600px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th scope="col" className="rounded-l-[10px] bg-secondary px-2.5 py-2 font-medium">Atividade</th>
                <th scope="col" className="bg-secondary px-2.5 py-2 font-medium">Área</th>
                <th scope="col" className="bg-secondary px-2.5 py-2 font-medium">Situação</th>
                <th scope="col" className="rounded-r-[10px] bg-secondary px-2.5 py-2 text-right font-medium">Quando</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-muted-foreground">
                    Nenhuma atividade com esse filtro.
                  </td>
                </tr>
              ) : (
                rows.map(({ item, title, detail, pill }) => (
                  <tr key={`${item.kind}-${item.at}-${item.subject}`} className="border-b border-border transition last:border-0 hover:bg-secondary/60">
                    <td className="px-2.5 py-3">
                      <b className="block font-medium">{title}</b>
                      <small className="block text-xs text-muted-foreground">
                        {[item.subject, detail].filter(Boolean).join(" · ")}
                      </small>
                    </td>
                    <td className="px-2.5 py-3">{AREAS[item.area]}</td>
                    <td className="px-2.5 py-3">
                      <Pill tone={pill.tone}>{pill.label}</Pill>
                    </td>
                    <td className="px-2.5 py-3 text-right font-mono text-xs text-muted-foreground">
                      <time dateTime={item.at}>{whenLabel(item.at)}</time>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
