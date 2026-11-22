"use client";

import { animate, useReducedMotion } from "framer-motion";
import React, { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/** Número que conta até o valor; texto (como "87%") aparece direto. */
function AnimatedValue({ value }: { value: number | string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof value !== "number" || reduce) return;
    const controls = animate(0, value, {
      duration: 0.8,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (current) => {
        node.textContent = Math.round(current).toLocaleString("pt-BR");
      },
    });
    return () => controls.stop();
  }, [value, reduce]);
  return (
    <span ref={ref} className="tabular-nums">
      {typeof value === "number" ? value.toLocaleString("pt-BR") : value}
    </span>
  );
}

/**
 * Indicador no padrão da Visão geral: rótulo, número grande, variação opcional e
 * uma linha de contexto. Sem minigráfico quando não há histórico real.
 */
export function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
  change,
  loading,
  className,
}: {
  label: string;
  value: number | string;
  detail?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: "good" | "bad" | "warn";
  change?: { text: string; good: boolean } | null;
  loading?: boolean;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "grid min-w-0 content-start gap-1 rounded-2xl border border-border bg-card px-[18px] pb-4 pt-4 shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]",
        className,
      )}
    >
      <span className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span className="truncate">{label}</span>
        {Icon && <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />}
      </span>
      <span
        className={cn(
          "mt-1 text-[28px] font-medium leading-tight tracking-[-0.04em] sm:text-[30px]",
          tone === "good" && "text-success",
          tone === "bad" && "text-danger",
          tone === "warn" && "text-warning",
        )}
      >
        {loading ? <span className="inline-block h-8 w-14 animate-pulse rounded-lg bg-muted align-middle" /> : <AnimatedValue value={value} />}
      </span>
      {(detail || change) && (
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {change && (
            <span
              className={cn(
                "rounded-md px-1.5 py-0.5 font-mono text-xs",
                change.good ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
              )}
            >
              {change.text}
            </span>
          )}
          {detail}
        </span>
      )}
    </article>
  );
}
