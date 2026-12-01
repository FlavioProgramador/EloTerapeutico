"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useId } from "react";

import { Card, CardHeader, CountUp } from "@/features/dashboard/components/primitives";
import { cn } from "@/lib/utils";

export const moneyFormat = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
export const moneyExactFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const intFormat = new Intl.NumberFormat("pt-BR");
const percentFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const monthName = new Intl.DateTimeFormat("pt-BR", { month: "short" });

export const formatInt = (value: number) => intFormat.format(Math.round(value));
export const formatPercent = (value: number) => `${percentFormat.format(value)}%`;
export const formatMoney = (value: number) => moneyFormat.format(value);
/** 27130 → "27,1 mil": rótulos curtos dentro dos gráficos. */
export const formatThousands = (value: number) =>
  Math.abs(value) >= 1000
    ? `${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`
    : moneyFormat.format(value);

export function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** "11/2026" → "nov"; outros rótulos passam direto. */
export function shortMonth(label: string) {
  const [month, year] = label.split("/").map(Number);
  if (!month || !year) return label;
  return monthName.format(new Date(year, month - 1, 1)).replace(".", "");
}

export function initials(name: string) {
  return name
    .split(" ")
    .filter((part) => part.length > 1)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

/** Atraso de entrada em cascata para barras e linhas. */
export const stagger = (index: number, base = 0.15, step = 0.06) => ({
  animationDelay: `${(base + index * step).toFixed(2)}s`,
});

export const growY = "origin-bottom motion-safe:animate-[grow-bar_0.7s_cubic-bezier(.2,.8,.2,1)_both]";
export const growX = "origin-left motion-safe:animate-[grow-x_0.9s_cubic-bezier(.2,.8,.2,1)_both]";

/** Cartão de gráfico: título, descrição, ação opcional e corpo. */
export function Panel({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <Card aria-labelledby={titleId} className={cn("flex flex-col", className)}>
      <CardHeader titleId={titleId} title={title} description={description} action={action} />
      <div className="flex min-h-0 flex-1 flex-col px-5 pb-5 pt-3.5">{children}</div>
    </Card>
  );
}

export function EmptyChart({ message = "Nenhum dado neste período." }: { message?: string }) {
  return (
    <div className="grid min-h-40 flex-1 place-items-center rounded-xl border border-dashed border-border px-6 text-center text-[13.5px] text-muted-foreground">
      {message}
    </div>
  );
}

export function Legend({ items }: { items: Array<{ label: string; className: string }> }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className={cn("size-[9px] rounded-[3px]", item.className)} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

/** Anel pequeno do canto dos indicadores. `color` é uma cor CSS. */
export function Ring({ ratio, color, size = 52 }: { ratio: number; color: string; size?: number }) {
  const reduce = useReducedMotion();
  const value = Math.max(0, Math.min(1, ratio));
  return (
    <svg width={size} height={size} viewBox="0 0 60 60" aria-hidden="true" className="shrink-0 -rotate-90">
      <circle cx="30" cy="30" r="24" fill="none" stroke="hsl(var(--secondary))" strokeWidth="7" />
      {value > 0 && (
        <motion.circle
          cx="30"
          cy="30"
          r="24"
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: value }}
          transition={{ duration: 1.1, ease: [0.2, 0.8, 0.2, 1], delay: 0.2 }}
        />
      )}
    </svg>
  );
}

/** Linha curta de tendência, só quando há pelo menos dois pontos reais. */
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const reduce = useReducedMotion();
  if (values.length < 2 || values.every((value) => value === values[0])) return null;
  const width = 96;
  const height = 36;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const points = values.map((value, index) => [
    (index / (values.length - 1)) * width,
    height - 4 - ((value - min) / (max - min || 1)) * (height - 8),
  ]);
  const path = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="shrink-0 overflow-visible">
      <motion.path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.2, ease: [0.2, 0.8, 0.2, 1] }}
      />
      <motion.circle
        cx={last[0]}
        cy={last[1]}
        r="3.5"
        fill={color}
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1 }}
      />
    </svg>
  );
}

/** Indicador do topo das abas: número que conta, nota e um visual à direita. */
export function Kpi({
  label,
  value,
  format,
  note,
  side,
  tone,
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  note?: React.ReactNode;
  side?: React.ReactNode;
  tone?: "good" | "bad" | "warn";
}) {
  return (
    <article className="grid min-w-0 content-start gap-1.5 rounded-2xl border border-border bg-card px-[18px] py-4 shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)]">
      <span className="truncate text-[11px] font-medium uppercase tracking-[0.11em] text-muted-foreground">{label}</span>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <CountUp
            value={value}
            format={format}
            className={cn(
              "block truncate text-[28px] font-medium leading-tight tracking-[-0.04em] sm:text-[30px]",
              tone === "good" && "text-success",
              tone === "bad" && "text-danger",
              tone === "warn" && "text-warning",
            )}
          />
          {note && <span className="mt-0.5 block text-xs text-muted-foreground">{note}</span>}
        </div>
        {side}
      </div>
    </article>
  );
}

/** Balão escuro que segue o item em foco dentro de um contêiner `relative`. */
export function ChartTip({
  left,
  top,
  title,
  rows,
}: {
  left: string;
  top: string;
  title: string;
  rows: Array<[string, string]>;
}) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[10px] bg-foreground px-2.5 py-1.5 text-xs text-background shadow-[0_12px_30px_-12px_rgba(0,0,0,0.45)]"
      style={{ left, top }}
    >
      <b className="mb-0.5 block font-medium">{title}</b>
      {rows.map(([key, value]) => (
        <span key={key} className="flex justify-between gap-3 opacity-80">
          <span>{key}</span>
          <span className="tabular-nums">{value}</span>
        </span>
      ))}
    </div>
  );
}

export function TableShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[760px] text-left text-[13px] [&_td]:py-2.5 [&_td]:pr-3 [&_th]:py-2.5 [&_th]:pr-3 [&_th]:font-medium">
        {children}
      </table>
    </div>
  );
}

export function KpiRow({ children }: { children: React.ReactNode }) {
  return <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</section>;
}
