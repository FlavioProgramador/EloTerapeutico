"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Gauge, RotateCw } from "lucide-react";

import { cn } from "@/lib/utils";

import { type AssistantUsageReport, type AssistantUsageTotals, getAssistantUsage } from "./api";
import { costLabel, failureLabel, limitShare, numberLabel } from "./usage-format";

const PERIODS = [7, 30, 90] as const;

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warning" }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 font-mono text-xl text-foreground", tone === "warning" && "text-warning")}>{value}</dd>
      {hint ? <dd className="mt-0.5 text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

function Totals({ totals, report }: { totals: AssistantUsageTotals; report: AssistantUsageReport }) {
  const failureRate = totals.calls ? Math.round((totals.failures * 100) / totals.calls) : 0;
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Tile label="Mensagens" value={numberLabel(totals.requests)} hint={`${numberLabel(totals.calls)} chamadas à IA`} />
      <Tile
        label="Falhas"
        value={numberLabel(totals.failures)}
        hint={totals.calls ? `${failureRate}% das chamadas${totals.rate_limited ? `, ${totals.rate_limited} por limite do provedor` : ""}` : "nenhuma chamada"}
        tone={failureRate >= 10 ? "warning" : undefined}
      />
      <Tile
        label="Tokens"
        value={numberLabel(totals.prompt_tokens + totals.completion_tokens)}
        hint={
          totals.without_tokens
            ? `${totals.without_tokens} chamadas sem contagem do provedor`
            : `${numberLabel(totals.prompt_tokens)} de entrada · ${numberLabel(totals.completion_tokens)} de saída`
        }
      />
      <Tile
        label="Custo estimado"
        value={costLabel(totals.cost, report.price.currency)}
        hint={report.price.configured ? "pelos tokens informados" : "sem preço configurado"}
      />
    </dl>
  );
}

function LimitBar({ report }: { report: AssistantUsageReport }) {
  const { used, max, period } = report.limit;
  const share = limitShare(used, max);
  return (
    <section aria-labelledby="lia-limite" className="rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="lia-limite" className="text-sm font-semibold text-foreground">
          Seu limite
        </h2>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono text-foreground">{used}</span> de {max} mensagens na última {period}
        </p>
      </div>
      <div
        role="meter"
        aria-labelledby="lia-limite"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(used, max)}
        className="mt-3 h-2 overflow-hidden rounded-full bg-secondary"
      >
        <div
          className={cn("h-full rounded-full", share >= 90 ? "bg-danger" : share >= 70 ? "bg-warning" : "bg-primary")}
          style={{ width: `${share}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Passou do limite, a Lia pede para esperar alguns minutos. O limite vale por pessoa.
      </p>
    </section>
  );
}

/** Mensagens por dia: uma série, barras finas, dica ao passar o mouse e tabela para leitor de tela. */
function DailyBars({ days }: { days: Array<{ date: string; requests: number; failures: number }> }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!days.length) return null;
  const peak = Math.max(...days.map((day) => day.requests), 1);
  const label = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const active = hover === null ? null : days[hover];
  return (
    <section aria-labelledby="lia-por-dia" className="rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="lia-por-dia" className="text-sm font-semibold text-foreground">
          Mensagens por dia na clínica
        </h2>
        <p className="min-h-5 text-xs text-muted-foreground" aria-hidden="true">
          {active ? `${label(active.date)}: ${active.requests} mensagens, ${active.failures} falhas` : `pico: ${peak}`}
        </p>
      </div>
      <div className="mt-3 flex h-28 items-end gap-[2px] border-b border-border" aria-hidden="true" onMouseLeave={() => setHover(null)}>
        {days.map((day, index) => (
          <div
            key={day.date}
            className="flex h-full min-w-[3px] flex-1 items-end"
            onMouseEnter={() => setHover(index)}
          >
            <div
              className={cn("w-full rounded-t-[4px] bg-primary transition-opacity", hover !== null && hover !== index && "opacity-50")}
              style={{ height: `${Math.max(2, (day.requests / peak) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground" aria-hidden="true">
        <span>{label(days[0].date)}</span>
        <span>{label(days[days.length - 1].date)}</span>
      </div>
      <table className="sr-only">
        <caption>Mensagens e falhas por dia</caption>
        <thead>
          <tr>
            <th scope="col">Dia</th>
            <th scope="col">Mensagens</th>
            <th scope="col">Falhas</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.date}>
              <td>{label(day.date)}</td>
              <td>{day.requests}</td>
              <td>{day.failures}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: React.ReactNode[][] }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{caption}</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              {head.map((item, index) => (
                <th key={item} scope="col" className={cn("py-1.5 font-medium", index > 0 && "text-right")}>
                  {item}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-t border-border">
                {row.map((cell, index) => (
                  <td key={index} className={cn("py-2", index > 0 && "text-right font-mono")}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function LiaUsage() {
  const [days, setDays] = useState<number>(30);
  const usage = useQuery({ queryKey: ["assistant", "usage", days], queryFn: () => getAssistantUsage(days) });
  const report = usage.data;

  return (
    <div className="mx-auto w-full max-w-[960px] space-y-4 px-4 py-6 md:px-6">
      <Link href="/dashboard/lia" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar para a Lia
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground">
            <Gauge className="h-5 w-5 text-primary" aria-hidden="true" /> Uso da Lia
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {report?.provider ? `${report.provider.label} · modelo ${report.provider.model}. ` : ""}
            Só números: nenhuma conversa aparece aqui.
          </p>
        </div>
        <div role="group" aria-label="Período" className="flex rounded-full border border-border bg-card p-0.5">
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => setDays(value)}
              className={cn(
                "rounded-full px-3 py-1 text-xs transition",
                days === value ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {value} dias
            </button>
          ))}
        </div>
      </div>

      {usage.isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Carregando o uso da Lia">
          <div className="h-24 animate-pulse rounded-2xl bg-secondary/70" />
          <div className="h-40 animate-pulse rounded-2xl bg-secondary/70" />
        </div>
      ) : usage.isError || !report ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 text-sm">
          Não foi possível carregar o uso da Lia.
          <button type="button" onClick={() => usage.refetch()} className="inline-flex items-center gap-1 underline">
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> Tentar de novo
          </button>
        </p>
      ) : (
        <>
          <LimitBar report={report} />

          <section aria-labelledby="lia-meu-uso" className="space-y-2">
            <h2 id="lia-meu-uso" className="text-sm font-semibold text-foreground">
              Seu uso nos últimos {report.days} dias
            </h2>
            {report.mine.calls === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                Você ainda não usou a Lia neste período.
              </p>
            ) : (
              <Totals totals={report.mine} report={report} />
            )}
          </section>

          {report.clinic && (
            <section aria-labelledby="lia-clinica" className="space-y-3 border-t border-border pt-4">
              <h2 id="lia-clinica" className="text-sm font-semibold text-foreground">
                Clínica inteira (visível para dono e admin)
              </h2>
              <Totals totals={report.clinic.totals} report={report} />
              <DailyBars days={report.clinic.by_day} />
              <div className="grid gap-3 md:grid-cols-2">
                {report.clinic.people.length > 0 && (
                  <Table
                    caption="Por pessoa"
                    head={["Pessoa", "Mensagens", "Falhas", "Custo"]}
                    rows={report.clinic.people.map((item) => [
                      item.name,
                      numberLabel(item.requests),
                      numberLabel(item.failures),
                      costLabel(item.cost, report.price.currency),
                    ])}
                  />
                )}
                {report.clinic.models.length > 0 && (
                  <Table
                    caption="Por modelo"
                    head={["Modelo", "Chamadas", "Falhas"]}
                    rows={report.clinic.models.map((item) => [
                      <span key="m" className="break-all font-mono text-xs">{item.model}</span>,
                      numberLabel(item.calls),
                      numberLabel(item.failures),
                    ])}
                  />
                )}
              </div>
            </section>
          )}

          {report.failures.length > 0 && (
            <section aria-labelledby="lia-falhas" className="rounded-2xl border border-border bg-card p-4">
              <h2 id="lia-falhas" className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" /> Falhas recentes
              </h2>
              <ul className="mt-2 divide-y divide-border text-sm">
                {report.failures.map((item, index) => (
                  <li key={`${item.at}-${index}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <span>
                      {failureLabel(item.status, item.error)}
                      {item.person ? <span className="text-muted-foreground"> · {item.person}</span> : null}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(item.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
