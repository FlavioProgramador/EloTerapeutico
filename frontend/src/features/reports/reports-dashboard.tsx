"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  ChevronDown,
  Download,
  DollarSign,
  FileText,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState as EmptyStatePanel } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { StatCard } from "@/components/ui/stat-card";
import { cn } from "@/lib/utils";

import { reportsService, type ReportParams } from "./report-service";
import type {
  AppointmentsReport,
  ChartPoint,
  PatientsReport,
  ReportTab,
} from "./types";

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

const tabs: Array<{
  key: ReportTab;
  label: string;
  icon: typeof CalendarDays;
}> = [
  { key: "appointments", label: "Atendimentos", icon: CalendarDays },
  { key: "patients", label: "Pacientes", icon: Users },
  { key: "financial", label: "Financeiro", icon: DollarSign },
  { key: "online-scheduling", label: "Agendamento online", icon: TrendingUp },
];

const periodOptions = [
  { value: "today", label: "Hoje" },
  { value: "this_week", label: "Esta semana" },
  { value: "this_month", label: "Este mês" },
  { value: "last_30_days", label: "Últimos 30 dias" },
  { value: "last_90_days", label: "Últimos 90 dias" },
  { value: "this_year", label: "Este ano" },
  { value: "custom", label: "Personalizado" },
];

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR");
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function MetricCard({
  title,
  value,
  note,
  icon,
}: {
  title: string;
  value: string;
  note?: string;
  icon: typeof CalendarDays;
  tone?: "primary" | "success" | "warning" | "danger";
}) {
  return <StatCard label={title} value={value} detail={note} icon={icon} />;
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="grid min-h-44 place-items-center rounded-xl border border-dashed border-border px-6 text-center text-[13.5px] text-muted-foreground">
      {message}
    </div>
  );
}

function ChartCard({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="px-5 pb-3 pt-[18px]">
        <CardTitle className="text-[15px] font-medium tracking-tight">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function BarChart({
  points,
  moneyMode = false,
}: {
  points: ChartPoint[];
  moneyMode?: boolean;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const max = Math.max(1, ...points.map((item) => toNumber(item.value)));
  if (!points.some((item) => toNumber(item.value) > 0))
    return <EmptyState message="Nenhum dado para exibir neste período." />;
  return (
    <div className="flex h-64 items-end gap-2 border-b border-border px-1 pb-8 sm:gap-3">
      {points.map((item) => {
        const value = toNumber(item.value);
        const isHovered = hovered === item.label;
        const formatted = moneyMode ? money.format(value) : String(value);
        return (
          <div
            key={item.label}
            className="relative flex h-full flex-1 items-end justify-center"
            onMouseEnter={() => setHovered(item.label)}
            onMouseLeave={() => setHovered(null)}
          >
            {isHovered && (
              <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-semibold text-background shadow-lg pointer-events-none">
                {formatted}
                <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-foreground" />
              </div>
            )}
            <div
              className={cn(
                "w-full max-w-14 origin-bottom rounded-t-lg transition-colors duration-150 motion-safe:animate-[grow-bar_0.7s_cubic-bezier(.2,.8,.2,1)_both]",
                isHovered ? "bg-brand" : "bg-brand/70",
              )}
              style={{ height: `${Math.max(3, (value / max) * 100)}%` }}
            />
            <span
              className={cn(
                "absolute -bottom-7 max-w-20 truncate font-mono text-xs transition-colors",
                isHovered
                  ? "text-foreground font-semibold"
                  : "text-muted-foreground",
              )}
            >
              {item.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function HorizontalBars({
  points,
  moneyMode = false,
}: {
  points: ChartPoint[];
  moneyMode?: boolean;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const max = Math.max(1, ...points.map((item) => toNumber(item.value)));
  if (!points.some((item) => toNumber(item.value) > 0))
    return <EmptyState message="Nenhum dado para exibir neste período." />;
  return (
    <div className="space-y-4">
      {points.map((item) => {
        const value = toNumber(item.value);
        const isHovered = hovered === item.label;
        return (
          <div
            key={item.label}
            className={cn(
              "-mx-1.5 grid gap-1.5 rounded-lg p-1.5 transition-colors duration-150",
              isHovered && "bg-secondary",
            )}
            onMouseEnter={() => setHovered(item.label)}
            onMouseLeave={() => setHovered(null)}
          >
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <span
                className={cn(
                  "truncate transition-colors",
                  isHovered
                    ? "text-foreground font-semibold"
                    : "text-muted-foreground",
                )}
              >
                {item.label}
              </span>
              <strong
                className="font-mono text-xs font-normal text-muted-foreground"
              >
                {moneyMode ? money.format(value) : value}
              </strong>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-secondary">
              <div
                className={cn(
                  "h-full origin-left rounded-full transition-colors duration-300 motion-safe:animate-[grow-x_0.8s_cubic-bezier(.2,.8,.2,1)_both]",
                  isHovered ? "bg-brand" : "bg-brand/80",
                )}
                style={{ width: `${Math.max(2, (value / max) * 100)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Helpers para o SVG do gráfico de pizza
function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function buildArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number,
) {
  // Evita artefatos em 360°
  const safeEnd = endDeg - startDeg >= 360 ? startDeg + 359.99 : endDeg;
  const s1 = polarToCartesian(cx, cy, outerR, startDeg);
  const e1 = polarToCartesian(cx, cy, outerR, safeEnd);
  const s2 = polarToCartesian(cx, cy, innerR, safeEnd);
  const e2 = polarToCartesian(cx, cy, innerR, startDeg);
  const large = safeEnd - startDeg > 180 ? 1 : 0;
  return `M ${s1.x} ${s1.y} A ${outerR} ${outerR} 0 ${large} 1 ${e1.x} ${e1.y} L ${s2.x} ${s2.y} A ${innerR} ${innerR} 0 ${large} 0 ${e2.x} ${e2.y} Z`;
}

/** Situações têm cor fixa, a mesma da legenda da agenda; o resto segue a paleta. */
const STATUS_COLORS: Record<string, string> = {
  Agendada: "hsl(var(--warning))",
  Confirmada: "hsl(var(--brand))",
  Realizada: "hsl(var(--success))",
  Faltou: "hsl(var(--danger))",
  Cancelada: "hsl(var(--border-strong))",
  Reagendada: "hsl(var(--info))",
  Ativos: "hsl(var(--success))",
  Inativos: "hsl(var(--border-strong))",
};

function DonutChart({ points }: { points: ChartPoint[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const total = points.reduce((sum, item) => sum + toNumber(item.value), 0);

  const palette = useMemo(
    () => [
      "hsl(var(--brand))",
      "hsl(var(--success))",
      "hsl(var(--warning))",
      "hsl(var(--danger))",
      "hsl(var(--border-strong))",
      "hsl(var(--info))",
    ],
    [],
  );
  const cx = 50;
  const cy = 50;
  const outerR = 44;
  const innerR = 27;
  const popR = 6;

  // Calcula os ângulos de cada fatia
  const slices = useMemo(() => {
    if (!total) return [];
    let cumAngle = 0;
    return points.map((item, index) => {
      const pct = toNumber(item.value) / total;
      const startDeg = cumAngle;
      const endDeg = cumAngle + pct * 360;
      cumAngle = endDeg;
      const midDeg = startDeg + (endDeg - startDeg) / 2;
      // Direção do "pop out"
      const midRad = ((midDeg - 90) * Math.PI) / 180;
      const dx = Math.cos(midRad) * popR;
      const dy = Math.sin(midRad) * popR;
      return {
        item,
        index,
        startDeg,
        endDeg,
        midDeg,
        dx,
        dy,
        pct,
        color: STATUS_COLORS[item.label] ?? palette[index % palette.length],
      };
    });
  }, [points, total, palette, popR]);

  if (!total)
    return <EmptyState message="Nenhum dado para exibir neste período." />;

  const hoveredSlice = hovered !== null ? slices[hovered] : null;
  const hoveredPoint = hoveredSlice?.item ?? null;

  return (
    <div className="grid gap-5 md:grid-cols-[12rem_1fr] md:items-center">
      {/* SVG do donut */}
      <div className="relative mx-auto h-44 w-44">
        <svg
          viewBox="0 0 100 100"
          className="h-full w-full"
          style={{ overflow: "visible" }}
        >
          {slices.map(({ item, index, startDeg, endDeg, dx, dy, color }) => {
            const isHovered = hovered === index;
            const path = buildArcPath(cx, cy, outerR, innerR, startDeg, endDeg);
            return (
              <path
                key={item.label}
                d={path}
                fill={color}
                stroke="hsl(var(--card))"
                strokeWidth="1.2"
                style={{
                  transform: isHovered
                    ? `translate(${dx}px, ${dy}px)`
                    : "translate(0,0)",
                  transition:
                    "transform 0.2s ease, opacity 0.15s ease",
                  opacity: hovered !== null && !isHovered ? 0.55 : 1,
                  cursor: "pointer",
                }}
                onMouseEnter={() => setHovered(index)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}

          {/* Centro do donut */}
          <circle cx={cx} cy={cy} r={innerR - 1} fill="hsl(var(--card))" />
          {hoveredPoint ? (
            <>
              <text
                x={cx}
                y={cy - 4}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="currentColor"
                className="fill-foreground"
              >
                {hoveredPoint.value}
              </text>
              <text
                x={cx}
                y={cy + 7}
                textAnchor="middle"
                fontSize="5.5"
                fill="currentColor"
                className="fill-muted-foreground"
              >
                {percent.format((toNumber(hoveredPoint.value) / total) * 100)}%
              </text>
            </>
          ) : (
            <>
              <text
                x={cx}
                y={cy - 3}
                textAnchor="middle"
                fontSize="13"
                fontWeight="700"
                fill="currentColor"
                className="fill-foreground"
              >
                {total}
              </text>
              <text
                x={cx}
                y={cy + 8}
                textAnchor="middle"
                fontSize="5"
                fill="currentColor"
                className="fill-muted-foreground"
              >
                total
              </text>
            </>
          )}
        </svg>

        {/* Tooltip flutuante ao hover */}
        {hoveredSlice && (
          <div className="pointer-events-none absolute left-1/2 -top-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-foreground px-3 py-1.5 text-xs font-semibold text-background shadow-lg">
            {hoveredSlice.item.label}: {hoveredSlice.item.value} (
            {percent.format(hoveredSlice.pct * 100)}%)
            <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-foreground" />
          </div>
        )}
      </div>

      {/* Legenda */}
      <div className="space-y-2">
        {slices.map(({ item, index, color, pct }) => (
          <div
            key={item.label}
            className={cn(
              "flex cursor-default items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-[13px] transition-colors duration-150",
              hovered === index ? "bg-secondary" : "hover:bg-secondary/60",
            )}
            onMouseEnter={() => setHovered(index)}
            onMouseLeave={() => setHovered(null)}
          >
            <span className="flex items-center gap-2 text-muted-foreground">
              <i
                className={cn(
                  "h-2.5 w-2.5 rounded-[3px] transition-transform duration-150",
                  hovered === index && "scale-125",
                )}
                style={{ background: color }}
              />
              {item.label}
            </span>
            <strong
              className={cn(
                "font-mono text-xs font-normal text-foreground",
              )}
            >
              {item.value}{" "}
              <span className="font-normal text-muted-foreground">
                ({percent.format(pct * 100)}%)
              </span>
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function TableShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[760px] text-left text-[13px] [&_td]:py-2.5 [&_td]:pr-3 [&_th]:py-2.5 [&_th]:pr-3 [&_th]:font-medium">
        {children}
      </table>
    </div>
  );
}

function Tr({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "warning" | "danger" | "success" | null;
}) {
  const toneBg: Record<string, string> = {
    warning: "hover:bg-warning/5",
    danger: "hover:bg-danger/5",
    success: "hover:bg-success/5",
  };
  return (
    <tr
      className={cn(
        "cursor-default transition-colors duration-100 hover:bg-secondary/60",
        tone && toneBg[tone],
      )}
    >
      {children}
    </tr>
  );
}

function AppointmentsTab({ data }: { data: AppointmentsReport }) {
  const monthly = data.charts.monthly_evolution.map((row) => ({
    label: row.label,
    value: row.completed + row.cancelled + row.missed,
  }));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard
          title="Total de atendimentos"
          value={String(data.kpis.total)}
          note="Realizados, cancelados e faltas"
          icon={CalendarDays}
        />
        <MetricCard
          title="Comparecimento"
          value={`${percent.format(data.kpis.attendance_rate)}%`}
          icon={CalendarDays}
          tone="success"
        />
        <MetricCard
          title="Cancelamentos"
          value={`${percent.format(data.kpis.cancellation_rate)}%`}
          icon={CalendarDays}
          tone="danger"
        />
        <MetricCard
          title="Faltas"
          value={`${percent.format(data.kpis.miss_rate)}%`}
          icon={AlertTriangle}
          tone="warning"
        />
      </section>
      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Distribuição por situação">
          <DonutChart points={data.charts.status_distribution} />
        </ChartCard>
        <ChartCard title="Atendimentos por sala">
          <HorizontalBars points={data.charts.by_room} />
        </ChartCard>
        <ChartCard title="Atendimentos por convênio">
          <HorizontalBars points={data.charts.by_insurance} />
        </ChartCard>
        <ChartCard title="Horários mais ocupados">
          <BarChart points={data.charts.busy_hours} />
        </ChartCard>
        <ChartCard title="Evolução mensal" className="xl:col-span-2">
          <BarChart points={monthly} />
        </ChartCard>
      </section>
      <ChartCard
        title={`Atendimentos do período (${data.table.count})`}
      >
        {data.table.results.length === 0 ? (
          <EmptyState message="Nenhum atendimento encontrado para o período selecionado." />
        ) : (
          <TableShell>
            <thead className="bg-secondary text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Data</th>
                <th>Horário</th>
                <th>Paciente</th>
                <th>Profissional</th>
                <th>Situação</th>
                <th>Sala</th>
                <th>Convênio</th>
                <th className="pr-4 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.table.results.map((row) => (
                <Tr key={row.id}>
                  <td className="px-4 py-3 font-medium">
                    {formatDate(row.date)}
                  </td>
                  <td>{formatDateTime(row.start_time).split(", ")[1]}</td>
                  <td>{row.patient}</td>
                  <td>{row.professional}</td>
                  <td>{row.status_display}</td>
                  <td>{row.room}</td>
                  <td>{row.insurance}</td>
                  <td className="pr-4 text-right font-semibold">
                    {money.format(row.amount)}
                  </td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </ChartCard>
    </div>
  );
}

function PatientsTab({
  data,
  riskDays,
  onRiskDays,
}: {
  data: PatientsReport;
  riskDays: number;
  onRiskDays: (value: number) => void;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard
          title="Pacientes ativos"
          value={String(data.kpis.active_patients)}
          icon={Users}
        />
        <MetricCard
          title="Novos no período"
          value={String(data.kpis.new_patients)}
          icon={Users}
        />
        <MetricCard
          title="Risco de evasão"
          value={String(data.kpis.evasion_risk)}
          note={`${riskDays}+ dias sem agendamento`}
          icon={AlertTriangle}
          tone="warning"
        />
        <MetricCard
          title="Retenção"
          value={`${percent.format(data.kpis.retention_rate)}%`}
          icon={TrendingUp}
          tone="success"
        />
      </section>
      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Novos pacientes por mês">
          <BarChart points={data.charts.new_patients_by_month} />
        </ChartCard>
        <ChartCard title="Ativos e inativos">
          <DonutChart points={data.charts.active_vs_inactive} />
        </ChartCard>
        <ChartCard title="Pacientes por profissional">
          <HorizontalBars points={data.charts.patients_by_professional} />
        </ChartCard>
        <ChartCard title="Distribuição por faixa etária">
          <BarChart points={data.charts.age_distribution} />
        </ChartCard>
      </section>
      <ChartCard
        title={`Pacientes em risco de evasão (${data.risk.count})`}
      >
        <div className="mb-4 flex justify-end">
          <select
            className="h-9 rounded-lg border border-input bg-card px-3 text-xs"
            value={riskDays}
            onChange={(event) => onRiskDays(Number(event.target.value))}
          >
            <option value={15}>15+ dias sem agendamento</option>
            <option value={30}>30+ dias sem agendamento</option>
            <option value={60}>60+ dias sem agendamento</option>
            <option value={90}>90+ dias sem agendamento</option>
          </select>
        </div>
        {data.risk.results.length === 0 ? (
          <EmptyState message="Nenhum paciente em risco de evasão com os critérios selecionados." />
        ) : (
          <TableShell>
            <thead className="bg-secondary text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Paciente</th>
                <th>Profissional</th>
                <th>Último atendimento</th>
                <th>Próximo agendamento</th>
                <th>Dias sem consulta</th>
                <th>Situação</th>
                <th>Contato</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.risk.results.map((row) => (
                <Tr key={row.id} tone="warning">
                  <td className="px-4 py-3 font-medium">{row.patient}</td>
                  <td>{row.professional}</td>
                  <td>{formatDate(row.last_appointment)}</td>
                  <td>{formatDate(row.next_appointment)}</td>
                  <td className="font-semibold text-warning">
                    {row.days_without_appointment}d
                  </td>
                  <td>{row.status_display}</td>
                  <td>{row.contact || "-"}</td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </ChartCard>
    </div>
  );
}

function FinancialTab({ data }: { data: any }) {
  const transactions = data.transactions?.results ?? [];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard
          title="Títulos em atraso"
          value={String(data.kpis?.overdue_titles ?? 0)}
          icon={AlertTriangle}
          tone="warning"
        />
        <MetricCard
          title="Valor em atraso"
          value={money.format(toNumber(data.kpis?.overdue_value))}
          icon={FileText}
          tone="danger"
        />
        <MetricCard
          title="Resultado operacional"
          value={money.format(toNumber(data.kpis?.operational_result))}
          icon={DollarSign}
          tone="success"
        />
        <MetricCard
          title="Receita projetada (3 meses)"
          value={money.format(toNumber(data.kpis?.projected_revenue_3m))}
          icon={TrendingUp}
        />
      </section>
      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Inadimplência por paciente">
          {(data.delinquency_by_patient ?? []).length === 0 ? (
            <EmptyState message="Nenhum título em atraso no período." />
          ) : (
            <TableShell>
              <thead className="bg-secondary text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Paciente</th>
                  <th>Valor</th>
                  <th>Títulos</th>
                  <th>Dias em atraso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.delinquency_by_patient.map((row: any) => (
                  <tr key={row.patient}>
                    <td className="px-4 py-3 font-medium">{row.patient}</td>
                    <td>{money.format(toNumber(row.value))}</td>
                    <td>{row.titles}</td>
                    <td>{row.days_overdue} dias</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </ChartCard>
        <ChartCard title="Faturamento por convênio">
          <BarChart points={data.revenue_by_insurance ?? []} moneyMode />
        </ChartCard>
        <ChartCard title="DRE simplificado" className="xl:col-span-2">
          <div className="divide-y divide-border rounded-xl border border-border">
            {[
              ["Receita bruta", data.dre?.gross_revenue],
              ["Cancelamentos", data.dre?.cancellations],
              ["Receita líquida", data.dre?.net_revenue],
              ["Despesas", data.dre?.expenses],
              ["Resultado operacional", data.dre?.operational_result],
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="flex items-center justify-between px-4 py-3 text-sm"
              >
                <span className="text-muted-foreground">{label}</span>
                <strong className="font-medium tabular-nums">{money.format(toNumber(value))}</strong>
              </div>
            ))}
          </div>
        </ChartCard>
        <ChartCard
          title="Projeção de receita nos próximos 3 meses"
          className="xl:col-span-2"
        >
          <div className="mb-5 grid gap-3 md:grid-cols-3">
            <MetricCard
              title="Mensalidades ativas"
              value={`${money.format(toNumber(data.projection?.monthly_active))}/mês`}
              icon={DollarSign}
            />
            <MetricCard
              title="Pacotes restantes"
              value={money.format(toNumber(data.projection?.package_remaining))}
              icon={FileText}
            />
            <MetricCard
              title="Total projetado (3 meses)"
              value={money.format(
                toNumber(data.projection?.projected_total_3m),
              )}
              icon={TrendingUp}
            />
          </div>
          <BarChart points={data.projection?.series ?? []} moneyMode />
        </ChartCard>
      </section>
      <ChartCard
        title={`Lançamentos financeiros (${data.transactions?.count ?? 0})`}
      >
        {transactions.length === 0 ? (
          <EmptyState message="Nenhum lançamento financeiro no período." />
        ) : (
          <TableShell>
            <thead className="bg-secondary text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Data</th>
                <th>Tipo</th>
                <th>Descrição</th>
                <th>Paciente</th>
                <th>Categoria</th>
                <th>Convênio</th>
                <th>Valor</th>
                <th>Situação</th>
                <th>Vencimento</th>
                <th>Pagamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {transactions.map((row: any) => (
                <tr key={row.id}>
                  <td className="px-4 py-3 font-medium">
                    {formatDate(row.date)}
                  </td>
                  <td>{row.type_display}</td>
                  <td>{row.description}</td>
                  <td>{row.patient}</td>
                  <td>{row.category_display}</td>
                  <td>{row.insurance}</td>
                  <td className="font-semibold">
                    {money.format(toNumber(row.amount))}
                  </td>
                  <td>{row.status_display}</td>
                  <td>{formatDate(row.due_date)}</td>
                  <td>{row.paid_at ? formatDateTime(row.paid_at) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </ChartCard>
    </div>
  );
}

function OnlineSchedulingTab({ data }: { data: any }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <p className="text-sm text-muted-foreground">
        Acompanhe a página pública de agendamento.
      </p>
      {!data.enabled && (
        <div className="rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
          O agendamento online está desativado. Ative em Configurações.
        </div>
      )}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard
          title="Visualizações"
          value={String(data.kpis?.views ?? 0)}
          note={`${data.kpis?.unique_views ?? 0} únicas`}
          icon={BarChart3}
        />
        <MetricCard
          title="Solicitações"
          value={String(data.kpis?.requests ?? 0)}
          note={`${data.kpis?.pending_requests ?? 0} pendentes`}
          icon={CalendarDays}
        />
        <MetricCard
          title="Conversão"
          value={`${percent.format(toNumber(data.kpis?.conversion_rate))}%`}
          note="visitas que viraram solicitação"
          icon={TrendingUp}
        />
        <MetricCard
          title="Tempo médio de aprovação"
          value={`${data.kpis?.average_approval_minutes ?? 0} min`}
          icon={CalendarDays}
        />
      </section>
      <section className="grid gap-3 md:grid-cols-3">
        <MetricCard
          title="Aprovadas"
          value={String(data.statuses?.approved?.count ?? 0)}
          note={`${data.statuses?.approved?.percentage ?? 0}%`}
          icon={CalendarDays}
          tone="success"
        />
        <MetricCard
          title="Pendentes"
          value={String(data.statuses?.pending?.count ?? 0)}
          note={`${data.statuses?.pending?.percentage ?? 0}%`}
          icon={AlertTriangle}
          tone="warning"
        />
        <MetricCard
          title="Rejeitadas"
          value={String(data.statuses?.rejected?.count ?? 0)}
          note={`${data.statuses?.rejected?.percentage ?? 0}%`}
          icon={AlertTriangle}
          tone="danger"
        />
      </section>
    </div>
  );
}

export function ReportsDashboard() {
  const [activeTab, setActiveTab] = useState<ReportTab>("appointments");
  const [period, setPeriod] = useState("this_month");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [riskDays, setRiskDays] = useState(30);

  const params = useMemo<ReportParams>(
    () => ({
      period,
      start_date: period === "custom" ? startDate : undefined,
      end_date: period === "custom" ? endDate : undefined,
      risk_days: riskDays,
      page_size: 25,
    }),
    [period, startDate, endDate, riskDays],
  );
  const report = useQuery({
    queryKey: ["reports", activeTab, params],
    queryFn: () => reportsService.byTab(activeTab, params),
    enabled: period !== "custom" || Boolean(startDate && endDate),
  });

  async function handleExport() {
    try {
      const blob = await reportsService.download(activeTab, "csv", params);
      downloadBlob(blob, `relatorio-${activeTab}.csv`);
      toast.success("Relatório exportado.");
    } catch {
      toast.error("Não foi possível exportar o relatório. Tente de novo.");
    }
  }

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Relatórios"
        description="Atendimentos, pacientes e receita do consultório no período escolhido."
        actions={
          <>
            <label className="relative inline-flex">
              <span className="sr-only">Período</span>
              <select
                className="h-10 appearance-none rounded-full border border-border bg-card pl-4 pr-9 text-sm font-medium outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
              >
                {periodOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </label>
            {period === "custom" && (
              <>
                <input
                  type="date"
                  aria-label="Data inicial"
                  className="h-10 rounded-full border border-border bg-card px-4 text-sm"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                />
                <input
                  type="date"
                  aria-label="Data final"
                  className="h-10 rounded-full border border-border bg-card px-4 text-sm"
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                />
              </>
            )}
            <Button variant="outline" leftIcon={<Download className="h-4 w-4" />} onClick={handleExport}>
              Exportar CSV
            </Button>
          </>
        }
      />
      <SegmentedTabs
        ariaLabel="Relatórios"
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map((tab) => ({ id: tab.key, label: tab.label, icon: tab.icon }))}
      />
      {report.isLoading && (
        <div className="h-[34rem] animate-pulse rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]" />
      )}
      {report.isError && (
        <Card>
          <EmptyStatePanel
            icon={<AlertTriangle />}
            title="Não foi possível carregar o relatório"
            description="Verifique sua conexão e tente novamente."
            action={
              <Button variant="outline" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => report.refetch()}>
                Tentar novamente
              </Button>
            }
          />
        </Card>
      )}
      {!report.isLoading &&
        !report.isError &&
        report.data &&
        activeTab === "appointments" && (
          <AppointmentsTab data={report.data as AppointmentsReport} />
        )}
      {!report.isLoading &&
        !report.isError &&
        report.data &&
        activeTab === "patients" && (
          <PatientsTab
            data={report.data as PatientsReport}
            riskDays={riskDays}
            onRiskDays={setRiskDays}
          />
        )}
      {!report.isLoading &&
        !report.isError &&
        report.data &&
        activeTab === "financial" && <FinancialTab data={report.data} />}
      {!report.isLoading &&
        !report.isError &&
        report.data &&
        activeTab === "online-scheduling" && (
          <OnlineSchedulingTab data={report.data} />
        )}
    </div>
  );
}
