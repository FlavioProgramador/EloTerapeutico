"use client";

import { motion, useReducedMotion } from "framer-motion";
import { LineChart, Table2 } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { holidaysBetween } from "../overview/series";
import { Card, useElementSize } from "./primitives";

const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
const monthOnly = new Intl.DateTimeFormat("pt-BR", { month: "short" });
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
const clean = (text: string) => text.replace(/\./g, "");

/** Teto com 4 divisões em passos redondos (1, 2 ou 5 × 10ⁿ). */
function niceMax(value: number) {
  if (value <= 0) return 4;
  const raw = value / 4;
  const power = Math.max(1, 10 ** Math.floor(Math.log10(raw)));
  const step = raw / power;
  return (step <= 1 ? 1 : step <= 2 ? 2 : step <= 5 ? 5 : 10) * power * 4;
}

export function TrendChart({
  title,
  meaning,
  totalLabel,
  changeLabel,
  dates,
  current,
  prior,
  days,
  formatValue,
  formatAxis,
  animationKey,
}: {
  title: string;
  meaning: string;
  totalLabel: string;
  changeLabel: string;
  dates: Date[];
  current: number[];
  prior: number[];
  days: number;
  formatValue: (value: number) => string;
  formatAxis: (value: number) => string;
  animationKey: string;
}) {
  const titleId = useId();
  const gradientId = useId();
  const reduce = useReducedMotion();
  const [view, setView] = useState<"chart" | "table">("chart");
  const [hover, setHover] = useState<number | null>(null);
  const [boxRef, { width, height }] = useElementSize<HTMLDivElement>();

  const left = 44;
  const right = 12;
  const top = 26;
  const bottom = 26;
  const max = niceMax(Math.max(...current, ...prior, 0) * 1.08);
  const count = current.length;
  const x = (index: number) => left + (count > 1 ? index / (count - 1) : 0) * Math.max(0, width - left - right);
  const y = (value: number) => top + (1 - value / max) * Math.max(0, height - top - bottom);
  const path = (values: number[]) =>
    values.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join(" ");

  const holidays = useMemo(() => {
    if (dates.length < 2) return [];
    return holidaysBetween(dates[0], dates[dates.length - 1]);
  }, [dates]);

  // Rótulos do eixo X, do fim para o começo, pulando os que encostariam no vizinho.
  // A largura vem do número de caracteres (fonte mono de 12px ≈ 7,2px por caractere).
  const xLabels = useMemo(() => {
    const count = dates.length;
    const plot = Math.max(0, width - left - right);
    const position = (index: number) => left + (count > 1 ? index / (count - 1) : 0) * plot;
    const wanted = Math.max(2, Math.floor(plot / 90));
    const every = Math.max(1, Math.ceil(count / wanted));
    const kept: Array<{ index: number; text: string; from: number; to: number }> = [];
    for (let index = count - 1; index >= 0; index -= 1) {
      if ((count - 1 - index) % every !== 0) continue;
      const date = dates[index];
      const text = clean(days <= 7 ? weekday.format(date) : days > 120 ? monthOnly.format(date) : dayMonth.format(date));
      const textWidth = text.length * 7.2;
      const x = position(index);
      const from = index === 0 ? x : index === count - 1 ? x - textWidth : x - textWidth / 2;
      const to = from + textWidth;
      const previous = kept[kept.length - 1];
      if (previous && to > previous.from - 12) continue;
      kept.push({ index, text, from, to });
    }
    return kept;
  }, [dates, days, width]);

  const ready = width > 0 && height > 0 && count > 1;
  const span = dates.length > 1 ? dates[dates.length - 1].getTime() - dates[0].getTime() : 1;
  // Posição de cada feriado e se o nome cabe sem encostar no anterior.
  type Anchor = "start" | "middle" | "end";
  const holidayMarks = holidays.reduce<Array<{ date: Date; name: string; x: number; label: boolean; anchor: Anchor }>>(
    (marks, holiday) => {
      const position = left + ((holiday.date.getTime() - dates[0].getTime()) / span) * (width - left - right);
      const half = (holiday.name.length * 6.6) / 2;
      // Perto das bordas o nome alinha para dentro em vez de cortar.
      const anchor: Anchor = position + half > width - right ? "end" : position - half < left ? "start" : "middle";
      const lastLabel = [...marks].reverse().find((mark) => mark.label);
      const label = days <= 90 && (!lastLabel || position - lastLabel.x > half * 2 + 16);
      return [...marks, { ...holiday, x: position, label, anchor }];
    },
    [],
  );

  return (
    <Card aria-labelledby={titleId} className="flex flex-col pb-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-[18px]">
        <div className="min-w-0">
          <h2 id={titleId} className="text-[15px] font-medium tracking-tight">
            {title}
          </h2>
          <p className="mt-0.5 max-w-[60ch] text-[13px] text-muted-foreground">
            {meaning}. Escolha outro indicador acima para trocar o gráfico.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3.5">
          <div className="flex gap-3.5 whitespace-nowrap text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="w-4 border-t-2 border-brand" />
              Este período
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="w-4 border-t-2 border-dashed border-muted-foreground" />
              Período anterior
            </span>
          </div>
          <div role="group" aria-label="Visualização" className="inline-flex rounded-[10px] border border-border bg-secondary p-0.5">
            {(
              [
                ["chart", "Ver gráfico", LineChart],
                ["table", "Ver tabela", Table2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                aria-label={label}
                title={label}
                onClick={() => setView(id)}
                className={cn(
                  "grid h-7 w-[30px] place-items-center rounded-lg text-muted-foreground transition",
                  view === id && "bg-card text-primary shadow-sm",
                )}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-2.5 px-5 pt-2.5">
        <b className="text-[26px] font-medium tracking-[-0.03em] tabular-nums">{totalLabel}</b>
        <span className="text-[13px] text-muted-foreground">{changeLabel}</span>
      </div>

      {view === "table" ? (
        <div className="mx-5 mt-3 max-h-[320px] flex-1 overflow-auto rounded-xl border border-border">
          <table className="w-full border-collapse text-[13px]">
            <caption className="sr-only">{title}, este período comparado ao anterior</caption>
            <thead>
              <tr className="sticky top-0 bg-secondary text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2 text-left font-medium">Data</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Este período</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Período anterior</th>
              </tr>
            </thead>
            <tbody>
              {dates
                .map((date, index) => ({ date, index }))
                .reverse()
                .map(({ date, index }) => (
                  <tr key={date.toISOString()} className="border-t border-border">
                    <td className="px-3 py-2">{dayMonth.format(date)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatValue(current[index])}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {formatValue(prior[index] ?? 0)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={boxRef} className="relative mx-3 mt-2 min-h-[260px] flex-1 sm:min-h-[300px]">
          {ready && (
            <svg
              width={width}
              height={height}
              className="absolute inset-0 overflow-visible"
              role="img"
              aria-label={`${title}: ${totalLabel}, ${changeLabel}. A tabela tem os valores dia a dia.`}
              onPointerMove={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                const ratio = (event.clientX - box.left - left) / Math.max(1, width - left - right);
                setHover(Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1)))));
              }}
              onPointerLeave={() => setHover(null)}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="hsl(var(--brand))" stopOpacity="0.22" />
                  <stop offset="1" stopColor="hsl(var(--brand))" stopOpacity="0" />
                </linearGradient>
              </defs>

              {[0, 1, 2, 3, 4].map((step) => {
                const value = (max / 4) * step;
                return (
                  <g key={step}>
                    <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="hsl(var(--border))" />
                    <text
                      x={left - 8}
                      y={y(value) + 4}
                      textAnchor="end"
                      className="fill-muted-foreground font-mono text-xs"
                    >
                      {formatAxis(value)}
                    </text>
                  </g>
                );
              })}

              {xLabels.map(({ index, text }) => (
                <text
                  key={index}
                  x={x(index)}
                  y={height - 6}
                  textAnchor={index === 0 ? "start" : index === count - 1 ? "end" : "middle"}
                  className="fill-muted-foreground font-mono text-xs"
                >
                  {text}
                </text>
              ))}

              {holidayMarks.map((holiday) => {
                const position = holiday.x;
                const showLabel = holiday.label;
                return (
                  <g key={holiday.date.toISOString()}>
                    <title>{holiday.name}</title>
                    <line
                      x1={position}
                      x2={position}
                      y1={top - 6}
                      y2={height - bottom}
                      stroke="hsl(var(--border-strong))"
                      strokeDasharray="2 3"
                    />
                    <rect
                      x={position - 3.5}
                      y={height - bottom - 3.5}
                      width={7}
                      height={7}
                      transform={`rotate(45 ${position} ${height - bottom})`}
                      fill="hsl(var(--warning))"
                    />
                    {showLabel && (
                      <text x={position} y={top - 10} textAnchor={holiday.anchor} className="fill-muted-foreground text-xs">
                        {holiday.name}
                      </text>
                    )}
                  </g>
                );
              })}

              <motion.path
                key={`area-${animationKey}`}
                d={`${path(current)} L${x(count - 1)} ${y(0)} L${x(0)} ${y(0)} Z`}
                fill={`url(#${gradientId})`}
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.9, delay: 0.3 }}
              />
              <path
                d={path(prior)}
                fill="none"
                stroke="hsl(var(--muted-foreground))"
                strokeWidth={1.4}
                strokeDasharray="3 4"
                opacity={0.8}
              />
              <motion.path
                key={`line-${animationKey}`}
                d={path(current)}
                fill="none"
                stroke="hsl(var(--brand))"
                strokeWidth={2.2}
                strokeLinejoin="round"
                strokeLinecap="round"
                initial={reduce ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1.2, ease: [0.2, 0.8, 0.2, 1] }}
              />
              <circle
                cx={x(count - 1)}
                cy={y(current[count - 1])}
                r={4}
                fill="hsl(var(--brand))"
                stroke="hsl(var(--card))"
                strokeWidth={2}
              />

              {hover !== null && (
                <g pointerEvents="none">
                  <line x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} stroke="hsl(var(--border-strong))" />
                  <circle cx={x(hover)} cy={y(prior[hover] ?? 0)} r={3.5} fill="hsl(var(--card))" stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} />
                  <circle cx={x(hover)} cy={y(current[hover])} r={4.5} fill="hsl(var(--brand))" stroke="hsl(var(--card))" strokeWidth={2} />
                </g>
              )}
            </svg>
          )}

          {ready && hover !== null && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute min-w-[160px] rounded-[10px] bg-foreground px-2.5 py-2 text-xs text-background shadow-xl"
              style={{
                left: Math.min(width - 172, Math.max(0, x(hover) + 12)),
                top: Math.max(0, y(current[hover]) - 72),
              }}
            >
              <b className="mb-1 block font-medium">{dayMonth.format(dates[hover])}</b>
              <span className="flex justify-between gap-3.5 opacity-75">
                Este período <span className="font-mono opacity-100">{formatValue(current[hover])}</span>
              </span>
              <span className="flex justify-between gap-3.5 opacity-75">
                Período anterior <span className="font-mono">{formatValue(prior[hover] ?? 0)}</span>
              </span>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
