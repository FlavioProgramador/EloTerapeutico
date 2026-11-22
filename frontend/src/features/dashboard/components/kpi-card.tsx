"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useId } from "react";

import { cn } from "@/lib/utils";

import { CountUp } from "./primitives";

function Sparkline({ values, active }: { values: number[]; active: boolean }) {
  const reduce = useReducedMotion();
  const gradientId = useId();
  if (values.length < 2) return <div className="h-10" />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values.map((value, index) => [
    (index / (values.length - 1)) * 100,
    37 - ((value - min) / span) * 34,
  ]);
  const line = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  const [lastX, lastY] = points[points.length - 1];
  const color = active ? "hsl(var(--brand))" : "hsl(var(--muted-foreground))";

  return (
    <div className="relative mt-1.5 h-10" aria-hidden="true">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-full w-full overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.22" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L100 40 L0 40 Z`} fill={`url(#${gradientId})`} />
        <motion.path
          key={line}
          d={line}
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
        />
      </svg>
      {/* Ponto final em HTML para não deformar com o SVG esticado. */}
      <span
        className="absolute h-[5px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: `${lastX}%`, top: `${(lastY / 40) * 100}%`, background: color }}
      />
    </div>
  );
}

export function KpiCard({
  label,
  value,
  format,
  change,
  goodWhenDown,
  note,
  spark,
  selected,
  onSelect,
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  /** `null` quando não há base de comparação (período anterior zerado). */
  change: number | null;
  goodWhenDown: boolean;
  note: string;
  spark: number[];
  selected: boolean;
  onSelect: () => void;
}) {
  const flat = change !== null && Math.abs(change) < 0.005;
  const better = change !== null && (goodWhenDown ? change < 0 : change > 0);
  const Arrow = change !== null && change < 0 ? ArrowDown : ArrowUp;

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "group grid h-full w-full min-w-0 gap-1 overflow-hidden rounded-2xl border bg-card px-[18px] pb-3.5 pt-4 text-left transition duration-200",
        "shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] hover:-translate-y-0.5",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-brand ring-[3px] ring-brand/20" : "border-border",
      )}
    >
      <span className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span className="truncate">{label}</span>
        <span
          aria-hidden="true"
          className={cn(
            "grid h-4 w-4 shrink-0 place-items-center rounded-full border-[1.5px]",
            selected ? "border-brand" : "border-border-strong",
          )}
        >
          {selected && <span className="h-2 w-2 rounded-full bg-brand" />}
        </span>
      </span>
      <CountUp
        value={value}
        format={format}
        className="mt-1 text-[28px] font-medium leading-tight tracking-[-0.04em] sm:text-[32px]"
      />
      <span className="flex min-h-[22px] flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {change === null ? (
          <span className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-xs">novo</span>
        ) : (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-xs",
              flat ? "bg-secondary text-muted-foreground" : better ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
            )}
          >
            {!flat && <Arrow aria-hidden="true" className="h-3 w-3" />}
            <span className="sr-only">{flat ? "estável, " : change < 0 ? "queda de " : "alta de "}</span>
            {Math.abs(change * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
          </span>
        )}
        <span className="truncate">{note}</span>
      </span>
      <Sparkline values={spark} active={selected} />
    </button>
  );
}
