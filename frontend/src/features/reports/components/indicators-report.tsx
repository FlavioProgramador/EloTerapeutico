"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

import { formatInt, formatMoney, formatPercent, Kpi, Panel, Sparkline } from "./report-kit";

type Metric =
  | "sessions_done"
  | "miss_rate"
  | "cancellation_rate"
  | "occupancy_rate"
  | "patients_seen"
  | "new_patients"
  | "retention_rate"
  | "revenue"
  | "average_ticket"
  | "overdue_amount";

interface TherapistRow {
  therapist_id: number;
  therapist: string;
  sessions_done: number;
  miss_rate: number | null;
  occupancy_rate: number | null;
  revenue?: string;
}

interface IndicatorsData {
  month: string;
  is_partial: boolean;
  scope: "own" | "organization";
  can_finance: boolean;
  has_working_hours: boolean;
  kpis: Record<Metric, number | string | null>;
  previous: Record<Metric, number | string | null>;
  deltas: Record<Metric, number | null>;
  therapists: TherapistRow[];
  trend: Array<{
    month: string;
    sessions_done: number;
    miss_rate: number | null;
    occupancy_rate: number | null;
    revenue: string | null;
  }>;
}

const monthName = new Intl.DateTimeFormat("pt-BR", { month: "short" });

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function labelOf(month: string) {
  const [year, value] = month.split("-").map(Number);
  return `${monthName.format(new Date(year, value - 1, 1)).replace(".", "")}/${String(year).slice(2)}`;
}

/** "Mais é melhor" (sessões, receita) ou "menos é melhor" (faltas, vencido). */
const LOWER_IS_BETTER = new Set<Metric>(["miss_rate", "cancellation_rate", "overdue_amount"]);

function Comparison({ metric, data, unit }: { metric: Metric; data: IndicatorsData; unit: "int" | "pct" | "money" }) {
  const delta = data.deltas[metric];
  const previous = data.previous[metric];
  if (delta === null || previous === null) return <span className="text-muted-foreground">sem base no mês anterior</span>;
  if (delta === 0) return <span className="text-muted-foreground">igual ao mês anterior</span>;
  const better = LOWER_IS_BETTER.has(metric) ? delta < 0 : delta > 0;
  const text =
    unit === "pct"
      ? `${delta > 0 ? "+" : ""}${delta.toLocaleString("pt-BR")} p.p.`
      : unit === "money"
        ? `${delta > 0 ? "+" : "−"}${formatMoney(Math.abs(delta))}`
        : `${delta > 0 ? "+" : ""}${formatInt(delta)}`;
  return (
    <span className={cn("font-medium", better ? "text-success" : "text-danger")}>
      {text} <span className="font-normal text-muted-foreground">vs. mês anterior</span>
    </span>
  );
}

/** Painel de indicadores: mês escolhido comparado ao anterior, por profissional e tendência de 6 meses. */
export function IndicatorsReport() {
  const [month, setMonth] = useState(currentMonth);
  const query = useQuery({
    queryKey: ["reports", "indicators", month],
    queryFn: async () => (await api.get<IndicatorsData>("reports/indicators/", { params: { month } })).data,
    enabled: /^\d{4}-\d{2}$/.test(month),
    placeholderData: (previous) => previous,
  });
  const data = query.data;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-sm font-medium">
          Mês
          <input
            type="month"
            value={month}
            max={currentMonth()}
            onChange={(event) => setMonth(event.target.value)}
            className="h-10 rounded-full border border-border bg-card px-4 text-sm"
          />
        </label>
        {data ? (
          <p className="text-xs text-muted-foreground">
            {data.scope === "own" ? "Seus números." : "Toda a clínica."}
            {data.is_partial ? " Mês em andamento: os números ainda vão mudar." : ""}
          </p>
        ) : null}
      </div>

      {query.isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Carregando indicadores">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
            <div key={item} className="h-[104px] animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : query.isError || !data ? (
        <Card>
          <EmptyState
            icon={<AlertTriangle />}
            title="Não foi possível carregar os indicadores"
            description="Verifique sua conexão e tente novamente."
            action={
              <Button variant="outline" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => query.refetch()}>
                Tentar novamente
              </Button>
            }
          />
        </Card>
      ) : (
        <div className={cn("grid gap-4", query.isFetching && "opacity-70 transition-opacity")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Sessões realizadas"
              value={Number(data.kpis.sessions_done ?? 0)}
              format={formatInt}
              note={<Comparison metric="sessions_done" data={data} unit="int" />}
              side={<Sparkline values={data.trend.map((point) => point.sessions_done)} color="hsl(var(--primary))" />}
            />
            <Kpi
              label="Faltas"
              value={Number(data.kpis.miss_rate ?? 0)}
              format={(value) => (data.kpis.miss_rate === null ? "—" : formatPercent(value))}
              note={<Comparison metric="miss_rate" data={data} unit="pct" />}
              tone={Number(data.kpis.miss_rate ?? 0) >= 15 ? "bad" : undefined}
            />
            <Kpi
              label="Ocupação da agenda"
              value={Number(data.kpis.occupancy_rate ?? 0)}
              format={(value) => (data.kpis.occupancy_rate === null ? "—" : formatPercent(value))}
              note={
                data.kpis.occupancy_rate === null ? (
                  <span className="text-muted-foreground">
                    {data.has_working_hours ? "sem sessões no período" : "cadastre o expediente em Configurações"}
                  </span>
                ) : (
                  <Comparison metric="occupancy_rate" data={data} unit="pct" />
                )
              }
            />
            <Kpi
              label="Retenção"
              value={Number(data.kpis.retention_rate ?? 0)}
              format={(value) => (data.kpis.retention_rate === null ? "—" : formatPercent(value))}
              note={<span className="text-muted-foreground">atendidos no mês anterior que voltaram</span>}
            />
            <Kpi
              label="Pacientes atendidos"
              value={Number(data.kpis.patients_seen ?? 0)}
              format={formatInt}
              note={<Comparison metric="patients_seen" data={data} unit="int" />}
            />
            <Kpi
              label="Pacientes novos"
              value={Number(data.kpis.new_patients ?? 0)}
              format={formatInt}
              note={<span className="text-muted-foreground">primeira sessão realizada no mês</span>}
            />
            {data.can_finance ? (
              <>
                <Kpi
                  label="Receita recebida"
                  value={Number(data.kpis.revenue ?? 0)}
                  format={formatMoney}
                  note={<Comparison metric="revenue" data={data} unit="money" />}
                  side={
                    <Sparkline values={data.trend.map((point) => Number(point.revenue ?? 0))} color="hsl(var(--success))" />
                  }
                />
                <Kpi
                  label="Vencido no mês"
                  value={Number(data.kpis.overdue_amount ?? 0)}
                  format={formatMoney}
                  note={
                    <span className="text-muted-foreground">
                      ticket médio {data.kpis.average_ticket ? formatMoney(Number(data.kpis.average_ticket)) : "—"}
                    </span>
                  }
                  tone={Number(data.kpis.overdue_amount ?? 0) > 0 ? "warn" : undefined}
                />
              </>
            ) : null}
          </div>

          <div className="grid gap-4 xl:grid-cols-12">
            <Panel
              title="Por profissional"
              description="Sessões, faltas e ocupação no mês."
              className="xl:col-span-7"
            >
              {data.therapists.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma sessão neste mês.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border px-3">
                  <table className="w-full min-w-[420px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Profissional</th>
                        <th className="py-2 pr-3 text-right font-medium">Sessões</th>
                        <th className="py-2 pr-3 text-right font-medium">Faltas</th>
                        <th className="py-2 pr-3 text-right font-medium">Ocupação</th>
                        {data.can_finance ? <th className="py-2 text-right font-medium">Receita</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {data.therapists.map((row) => (
                        <tr key={row.therapist_id} className="border-t border-border">
                          <td className="py-2 pr-3">{row.therapist}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{formatInt(row.sessions_done)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {row.miss_rate === null ? "—" : formatPercent(row.miss_rate)}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {row.occupancy_rate === null ? "—" : formatPercent(row.occupancy_rate)}
                          </td>
                          {data.can_finance ? (
                            <td className="py-2 text-right tabular-nums">{formatMoney(Number(row.revenue ?? 0))}</td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Últimos 6 meses" description="Sessões realizadas e, abaixo, a taxa de faltas." className="xl:col-span-5">
              <TrendBars trend={data.trend} />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

function TrendBars({ trend }: { trend: IndicatorsData["trend"] }) {
  const max = Math.max(1, ...trend.map((point) => point.sessions_done));
  return (
    <ol className="grid grid-cols-6 gap-2 pt-2" aria-label="Sessões e faltas por mês">
      {trend.map((point) => (
        <li
          key={point.month}
          className="flex flex-col items-center gap-1"
          aria-label={`${labelOf(point.month)}: ${point.sessions_done} sessões, ${
            point.miss_rate === null ? "sem faltas registradas" : `${point.miss_rate.toLocaleString("pt-BR")}% de faltas`
          }`}
        >
          <div className="flex h-40 w-full flex-col items-center justify-end gap-1" aria-hidden="true">
            <span className="text-xs tabular-nums text-muted-foreground">{point.sessions_done}</span>
            <span
              className="w-full max-w-10 rounded-t-md bg-primary/80"
              style={{ height: `${Math.max(4, (point.sessions_done / max) * 132)}px` }}
            />
          </div>
          <span className="text-[11px] capitalize text-muted-foreground" aria-hidden="true">
            {labelOf(point.month)}
          </span>
          <span className="text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
            {point.miss_rate === null ? "—" : `${point.miss_rate.toLocaleString("pt-BR")}%`}
          </span>
        </li>
      ))}
    </ol>
  );
}
