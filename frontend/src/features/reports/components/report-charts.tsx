"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useId, useState } from "react";

import { useElementSize } from "@/features/dashboard/components/primitives";
import { cn } from "@/lib/utils";

import { ChartTip, EmptyChart, formatPercent, growX, growY, stagger } from "./report-kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;

export interface Datum {
  label: string;
  value: number;
}

/* ------------------------------------------------------------------ */
/* Colunas verticais com destaque no maior valor                       */
/* ------------------------------------------------------------------ */

export function ColumnChart({
  data,
  ariaLabel,
  unit,
  tone = "brand",
  tipTitle = (item) => item.label,
  height = 190,
}: {
  data: Datum[];
  ariaLabel: string;
  unit: string;
  tone?: "brand" | "info";
  tipTitle?: (item: Datum) => string;
  height?: number;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (!data.some((item) => item.value > 0)) return <EmptyChart />;
  const max = Math.max(...data.map((item) => item.value));
  const peak = data.findIndex((item) => item.value === max);
  const strong = tone === "brand" ? "bg-brand" : "bg-info";
  const soft = tone === "brand" ? "bg-brand/25" : "bg-info/30";
  return (
    <div
      role="img"
      aria-label={`${ariaLabel}: ${data.map((item) => `${item.label} ${item.value}`).join(", ")}`}
      className="relative flex items-end gap-1.5 border-b border-border pt-6 sm:gap-2"
      style={{ height }}
      onMouseLeave={() => setHovered(null)}
    >
      {data.map((item, index) => {
        const isPeak = index === peak;
        return (
          <div
            key={item.label}
            className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end"
            onMouseEnter={() => setHovered(index)}
          >
            <span className="mb-1 min-h-4 font-mono text-xs text-muted-foreground">{isPeak ? item.value : ""}</span>
            <i
              className={cn(
                "block w-full max-w-10 rounded-[10px_10px_4px_4px] transition-[filter] duration-150",
                growY,
                isPeak || hovered === index ? strong : soft,
              )}
              style={{ height: `${Math.max(2, (item.value / max) * 100)}%`, ...stagger(index, 0.2, 0.05) }}
            />
            <span className="absolute -bottom-6 max-w-full truncate font-mono text-xs text-muted-foreground">
              {item.label}
            </span>
          </div>
        );
      })}
      {hovered !== null && (
        <ChartTip
          left={`${((hovered + 0.5) / data.length) * 100}%`}
          top={`calc(${100 - (data[hovered].value / max) * 100}% + 12px)`}
          title={tipTitle(data[hovered])}
          rows={[[unit, String(data[hovered].value)]]}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Barras empilhadas por mês                                           */
/* ------------------------------------------------------------------ */

/** Topo "redondo" do eixo, dividido em quatro marcas inteiras. */
function niceMax(raw: number) {
  const quarter = Math.max(1, raw / 4);
  const magnitude = 10 ** Math.floor(Math.log10(quarter));
  const steps = magnitude === 1 ? [1, 2, 3, 4, 5, 6, 8, 10] : [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = (steps.find((candidate) => candidate * magnitude >= quarter) ?? 10) * magnitude;
  return step * 4;
}

export interface StackSeries {
  key: string;
  label: string;
  className: string;
}

export function StackedColumns({
  rows,
  series,
  ariaLabel,
  format = String,
  axisFormat = String,
}: {
  rows: Array<{ label: string; values: Record<string, number> }>;
  series: StackSeries[];
  ariaLabel: string;
  format?: (value: number) => string;
  axisFormat?: (value: number) => string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const totals = rows.map((row) => series.reduce((sum, item) => sum + (row.values[item.key] ?? 0), 0));
  if (!totals.some(Boolean)) return <EmptyChart />;
  const max = niceMax(Math.max(...totals));
  const ticks = [4, 3, 2, 1, 0].map((index) => (max / 4) * index);
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 pb-6" style={{ height: 250 }}>
      <div aria-hidden="true" className="-my-2 flex flex-col justify-between text-right font-mono text-xs text-muted-foreground">
        {ticks.map((tick, index) => (
          <span key={index}>{axisFormat(tick)}</span>
        ))}
      </div>
      <div
        role="img"
        aria-label={`${ariaLabel}: ${rows
          .map((row) => `${row.label}, ${series.map((item) => `${format(row.values[item.key] ?? 0)} ${item.label.toLowerCase()}`).join(", ")}`)
          .join("; ")}`}
        className="relative flex items-end gap-2.5 border-b border-border bg-[linear-gradient(hsl(var(--border)/0.6)_1px,transparent_1px)] bg-[length:100%_25%] px-1 sm:gap-4"
        onMouseLeave={() => setHovered(null)}
      >
        {rows.map((row, index) => (
          <div
            key={row.label}
            className="relative mx-auto flex h-full max-w-14 flex-1 flex-col-reverse"
            onMouseEnter={() => setHovered(index)}
          >
            {series.map((item, k) => {
              const value = row.values[item.key] ?? 0;
              if (!value) return null;
              return (
                <i
                  key={item.key}
                  className={cn(
                    "block w-full last:rounded-t-lg",
                    growY,
                    item.className,
                    hovered !== null && hovered !== index && "opacity-60",
                  )}
                  style={{ height: `${(value / max) * 100}%`, ...stagger(index, 0.2 + k * 0.12, 0.06) }}
                />
              );
            })}
            <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-xs text-muted-foreground">
              {row.label}
            </span>
          </div>
        ))}
        {hovered !== null && (
          <ChartTip
            left={`${((hovered + 0.5) / rows.length) * 100}%`}
            top={`calc(${100 - (totals[hovered] / max) * 100}% - 6px)`}
            title={rows[hovered].label}
            rows={series.map((item) => [item.label, format(rows[hovered].values[item.key] ?? 0)])}
          />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Barras horizontais ranqueadas                                       */
/* ------------------------------------------------------------------ */

export function RankBars({
  data,
  format = String,
  barClassName = "bg-brand",
}: {
  data: Datum[];
  format?: (value: number) => string;
  barClassName?: string;
}) {
  const rows = data.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  if (!rows.length) return <EmptyChart />;
  const max = rows[0].value;
  const total = rows.reduce((sum, item) => sum + item.value, 0);
  return (
    <ul className="grid gap-3">
      {rows.map((item, index) => (
        <li key={item.label} className="grid gap-1.5">
          <div className="flex justify-between gap-3 text-[13.5px]">
            <span className="truncate">{item.label}</span>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {format(item.value)} · {Math.round((item.value / total) * 100)}%
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary">
            <i
              className={cn("block h-full rounded-full", growX, barClassName)}
              style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, ...stagger(index, 0.25, 0.08) }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Barra segmentada + lista com participação                           */
/* ------------------------------------------------------------------ */

export function SegmentBreakdown({
  data,
  ariaLabel,
  format = String,
}: {
  data: Array<Datum & { className: string }>;
  ariaLabel: string;
  format?: (value: number) => string;
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <EmptyChart />;
  const visible = data.filter((item) => item.value > 0);
  return (
    <div className="grid gap-4">
      <div
        role="img"
        aria-label={`${ariaLabel}: ${visible.map((item) => `${item.label} ${item.value}`).join(", ")}`}
        className="flex h-4 gap-[3px] overflow-hidden rounded-full"
      >
        {visible.map((item, index) => (
          <i
            key={item.label}
            title={`${item.label}: ${format(item.value)}`}
            className={cn("block h-full", growX, item.className)}
            style={{ flex: item.value, ...stagger(index, 0.3, 0.06) }}
          />
        ))}
      </div>
      <ul className="grid gap-1">
        {data.map((item) => (
          <li
            key={item.label}
            className="grid grid-cols-[10px_minmax(0,1fr)_auto_52px] items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-[13.5px] hover:bg-secondary"
          >
            <i aria-hidden="true" className={cn("size-2.5 rounded-[3px]", item.className)} />
            <span className="truncate">{item.label}</span>
            <b className="font-mono text-[12.5px] font-medium">{format(item.value)}</b>
            <span className="text-right font-mono text-xs text-muted-foreground">
              {formatPercent((item.value / total) * 100)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Medidor em meio círculo                                              */
/* ------------------------------------------------------------------ */

export function Gauge({
  ratio,
  label,
  caption,
  color = "hsl(var(--success))",
}: {
  ratio: number;
  label: string;
  caption: string;
  color?: string;
}) {
  const reduce = useReducedMotion();
  const value = Math.max(0, Math.min(1, ratio));
  const arc = "M20 100 A80 80 0 0 1 180 100";
  return (
    <div className="relative mx-auto w-full max-w-[220px]">
      <svg viewBox="0 0 200 112" aria-hidden="true" className="block w-full">
        <path d={arc} fill="none" stroke="hsl(var(--secondary))" strokeWidth="16" strokeLinecap="round" />
        {value > 0 && (
          <motion.path
            d={arc}
            fill="none"
            stroke={color}
            strokeWidth="16"
            strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: value }}
            transition={{ duration: 1.2, ease: EASE, delay: 0.2 }}
          />
        )}
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const angle = Math.PI * (1 - tick);
          return (
            <circle
              key={tick}
              cx={(100 + 98 * Math.cos(angle)).toFixed(1)}
              cy={(100 - 98 * Math.sin(angle)).toFixed(1)}
              r="1.6"
              fill="hsl(var(--border-strong))"
            />
          );
        })}
      </svg>
      <div className="absolute inset-x-0 bottom-1.5 text-center">
        <b className="block text-[30px] font-medium leading-tight tracking-[-0.04em] tabular-nums">{label}</b>
        <span className="text-xs text-muted-foreground">{caption}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Área com linha desenhada                                            */
/* ------------------------------------------------------------------ */

export function AreaTrend({
  data,
  ariaLabel,
  unit,
  color = "hsl(var(--brand))",
}: {
  data: Datum[];
  ariaLabel: string;
  unit: string;
  color?: string;
}) {
  const reduce = useReducedMotion();
  const gradientId = `area-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const [hovered, setHovered] = useState<number | null>(null);
  if (!data.some((item) => item.value > 0)) return <EmptyChart />;
  const width = size.width || 600;
  const height = size.height || 210;
  const pad = { left: 10, right: 10, top: 18, bottom: 26 };
  const max = Math.max(...data.map((item) => item.value)) * 1.15 || 1;
  const x = (index: number) =>
    data.length === 1 ? width / 2 : pad.left + (index / (data.length - 1)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + (1 - value / max) * (height - pad.top - pad.bottom);
  let line = `M${x(0)} ${y(data[0].value)}`;
  for (let index = 1; index < data.length; index += 1) {
    const mid = (x(index - 1) + x(index)) / 2;
    line += ` C${mid} ${y(data[index - 1].value)} ${mid} ${y(data[index].value)} ${x(index)} ${y(data[index].value)}`;
  }
  const area = `${line} L${x(data.length - 1)} ${height - pad.bottom} L${x(0)} ${height - pad.bottom} Z`;
  // Rótulos do eixo: no máximo ~7, sempre com o último.
  const every = Math.max(1, Math.ceil(data.length / 7));
  return (
    <div
      ref={ref}
      role="img"
      aria-label={`${ariaLabel}: ${data.map((item) => `${item.label} ${item.value}`).join(", ")}`}
      className="relative h-[210px]"
      onMouseLeave={() => setHovered(null)}
    >
      {size.width > 0 && (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.28" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((line) => {
            const lineY = pad.top + (line / 3) * (height - pad.top - pad.bottom);
            return <line key={line} x1="0" x2={width} y1={lineY} y2={lineY} stroke="hsl(var(--border))" strokeOpacity="0.7" />;
          })}
          <motion.path
            d={area}
            fill={`url(#${gradientId})`}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.3 }}
          />
          <motion.path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.3, ease: EASE }}
          />
          {data.map((item, index) => (
            <g key={item.label} onMouseEnter={() => setHovered(index)}>
              <rect x={x(index) - 20} y="0" width="40" height={height} fill="transparent" />
              <motion.circle
                cx={x(index)}
                cy={y(item.value)}
                r={hovered === index || index === data.length - 1 ? 5 : 3.5}
                fill="hsl(var(--card))"
                stroke={color}
                strokeWidth="2"
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 + index * 0.05 }}
              />
              {(index % every === 0 || index === data.length - 1) && (
                <text
                  x={x(index)}
                  y={height - 6}
                  textAnchor={index === 0 ? "start" : index === data.length - 1 ? "end" : "middle"}
                  className="fill-muted-foreground font-mono text-xs"
                >
                  {item.label}
                </text>
              )}
            </g>
          ))}
        </svg>
      )}
      {hovered !== null && size.width > 0 && (
        <ChartTip
          left={`${x(hovered)}px`}
          top={`${y(data[hovered].value) - 10}px`}
          title={data[hovered].label}
          rows={[[unit, String(data[hovered].value)]]}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cascata (faturamento → resultado)                                   */
/* ------------------------------------------------------------------ */

export interface WaterfallStep {
  label: string;
  /** Rótulo curto para telas estreitas. */
  short?: string;
  /** Valor da etapa; negativo quando desconta. */
  value: number;
  /** Base e topo da barra, nas mesmas unidades de `value`. */
  from: number;
  to: number;
  className: string;
}

export function Waterfall({
  steps,
  format,
  shortFormat,
  ariaLabel,
}: {
  steps: WaterfallStep[];
  format: (value: number) => string;
  shortFormat: (value: number) => string;
  ariaLabel: string;
}) {
  const top = Math.max(1, ...steps.map((step) => Math.max(step.from, step.to)));
  const bottom = Math.min(0, ...steps.map((step) => Math.min(step.from, step.to)));
  const span = top - bottom;
  const pos = (value: number) => ((value - bottom) / span) * 100;
  if (steps.every((step) => step.value === 0)) return <EmptyChart message="Nenhum lançamento neste período." />;
  return (
    <div>
      <div
        role="img"
        aria-label={`${ariaLabel}: ${steps.map((step) => `${step.label} ${format(step.value)}`).join(", ")}`}
        className="relative grid h-[240px] grid-cols-5 items-end gap-2 border-b border-border bg-[linear-gradient(hsl(var(--border)/0.6)_1px,transparent_1px)] bg-[length:100%_25%] px-1.5 pt-7 sm:gap-3.5"
      >
        {steps.map((step, index) => {
          const low = Math.min(step.from, step.to);
          const high = Math.max(step.from, step.to);
          return (
            <div key={step.label} className="relative h-full" title={`${step.label}: ${format(step.value)}`}>
              <i
                className={cn("absolute inset-x-[10%] rounded-lg", growY, step.className)}
                style={{
                  bottom: `${pos(low)}%`,
                  height: `${Math.max(0.8, pos(high) - pos(low))}%`,
                  ...stagger(index, 0.25, 0.14),
                }}
              />
              <em
                className="absolute inset-x-0 whitespace-nowrap text-center font-mono text-xs not-italic text-muted-foreground motion-safe:animate-[fade-in_0.5s_ease_both]"
                style={{ bottom: `calc(${pos(high)}% + 6px)`, ...stagger(index, 0.45, 0.14) }}
              >
                {step.value < 0 ? "−" : ""}
                {shortFormat(Math.abs(step.value))}
              </em>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-5 gap-2 px-1.5 pt-2 sm:gap-3.5">
        {steps.map((step) => (
          <span key={step.label} className="min-w-0 text-center text-xs leading-tight text-muted-foreground">
            <span className="hidden sm:inline">{step.label}</span>
            <span className="sm:hidden">{step.short ?? step.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rosca com legenda                                                   */
/* ------------------------------------------------------------------ */

export function DonutBreakdown({
  data,
  centerLabel,
  centerCaption,
  format,
  ariaLabel,
}: {
  data: Array<Datum & { color: string; className: string }>;
  centerLabel: string;
  centerCaption: string;
  format: (value: number) => string;
  ariaLabel: string;
}) {
  const reduce = useReducedMotion();
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <EmptyChart />;
  const visible = data.filter((item) => item.value > 0);
  const gap = visible.length > 1 ? 0.012 : 0;
  const fractions = visible.map((item) => item.value / total);
  const arcs = visible.map((item, index) => ({
    item,
    start: fractions.slice(0, index).reduce((sum, value) => sum + value, 0),
    length: Math.max(0.001, fractions[index] - gap),
  }));
  return (
    <div className="grid items-center gap-5 sm:grid-cols-[150px_minmax(0,1fr)]">
      <div className="relative mx-auto w-[150px]">
        <svg viewBox="0 0 120 120" role="img" aria-label={`${ariaLabel}: ${visible.map((item) => `${item.label} ${format(item.value)}`).join(", ")}`} className="block w-full -rotate-90">
          <circle cx="60" cy="60" r="46" fill="none" stroke="hsl(var(--secondary))" strokeWidth="16" />
          {arcs.map(({ item, start, length }, index) => (
            <motion.circle
              key={item.label}
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke={item.color}
              strokeWidth="16"
              pathLength={1}
              strokeDashoffset={-start}
              initial={reduce ? false : { strokeDasharray: "0 1" }}
              animate={{ strokeDasharray: `${length} 1` }}
              transition={{ duration: 0.9, ease: EASE, delay: 0.2 + index * 0.12 }}
            >
              <title>{`${item.label}: ${format(item.value)}`}</title>
            </motion.circle>
          ))}
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          <b className="text-[17px] font-medium tabular-nums">{centerLabel}</b>
          <span className="text-xs text-muted-foreground">{centerCaption}</span>
        </div>
      </div>
      <ul className="grid gap-1">
        {data.map((item) => (
          <li
            key={item.label}
            className="grid grid-cols-[10px_minmax(0,1fr)_auto_52px] items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-[13.5px] hover:bg-secondary"
          >
            <i aria-hidden="true" className={cn("size-2.5 rounded-[3px]", item.className)} />
            <span className="truncate">{item.label}</span>
            <b className="font-mono text-[12.5px] font-medium">{format(item.value)}</b>
            <span className="text-right font-mono text-xs text-muted-foreground">
              {formatPercent((item.value / total) * 100)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Funil                                                               */
/* ------------------------------------------------------------------ */

export function Funnel({
  steps,
  format,
}: {
  steps: Array<{ label: string; caption: string; value: number; className: string; dark?: boolean }>;
  format: (value: number) => string;
}) {
  const topValue = steps[0]?.value ?? 0;
  if (!topValue) return <EmptyChart message="Ainda não há acessos neste período." />;
  return (
    <ol className="grid gap-2.5">
      {steps.map((step, index) => {
        const previous = steps[index - 1];
        const width = Math.max(10, Math.sqrt(step.value / topValue) * 100);
        return (
          <li key={step.label} className="grid gap-2.5">
            {previous && (
              <span className="pl-[108px] font-mono text-xs text-muted-foreground sm:pl-[164px]">
                ↓ {previous.value ? formatPercent((step.value / previous.value) * 100) : "0%"} seguiram
              </span>
            )}
            <div className="grid grid-cols-[96px_minmax(0,1fr)_48px] items-center gap-3 sm:grid-cols-[150px_minmax(0,1fr)_64px]">
              <div className="min-w-0">
                <b className="block truncate text-sm font-medium">{step.label}</b>
                <small className="block truncate text-xs text-muted-foreground">{step.caption}</small>
              </div>
              <div>
                <div
                  className={cn(
                    "flex h-11 min-w-14 items-center rounded-xl px-3.5 font-mono text-[13px]",
                    growX,
                    step.className,
                    step.dark ? "text-white" : "text-foreground",
                  )}
                  style={{ width: `${width}%`, ...stagger(index, 0.25, 0.12) }}
                >
                  {format(step.value)}
                </div>
              </div>
              <span className="text-right font-mono text-xs text-muted-foreground">
                {formatPercent((step.value / topValue) * 100)}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
