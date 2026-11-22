"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useId } from "react";

import { cn } from "@/lib/utils";

import { Card, CardHeader, CountUp, Pill } from "./primitives";

const CAPSULES = 24;
const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long" });

/** Quantas sessões do mês já aconteceram, em cápsulas como uma régua. */
export function MonthProgress({ marked, done }: { marked: number; done: number }) {
  const titleId = useId();
  const reduce = useReducedMotion();
  const ratio = marked ? done / marked : 0;
  const filled = Math.round(CAPSULES * ratio);
  const month = monthName.format(new Date());

  return (
    <Card aria-labelledby={titleId} className="flex flex-col pb-[18px]">
      <CardHeader
        titleId={titleId}
        title={`${month.charAt(0).toUpperCase()}${month.slice(1)} até aqui`}
        description="Sessões marcadas no mês"
        action={marked ? <Pill tone="brand">{Math.round(ratio * 100)}%</Pill> : undefined}
      />
      <div className="flex items-baseline gap-2.5 px-5 pt-3.5">
        <CountUp value={done} format={(value) => String(Math.round(value))} className="text-[40px] font-medium leading-none tracking-[-0.045em]" />
        <span className="text-[13px] text-muted-foreground">
          {marked ? `de ${marked} já aconteceram` : "nenhuma sessão marcada ainda"}
        </span>
      </div>
      <div
        className="grid h-[52px] gap-1 px-5 pt-[18px]"
        style={{ gridTemplateColumns: `repeat(${CAPSULES}, minmax(0, 1fr))` }}
        role="img"
        aria-label={`${done} de ${marked} sessões do mês realizadas`}
      >
        {Array.from({ length: CAPSULES }, (_, index) => (
          <motion.i
            key={index}
            className={cn(
              "origin-bottom rounded-full",
              index < filled ? "bg-foreground" : index === filled && marked ? "bg-brand" : "bg-secondary",
            )}
            initial={reduce ? false : { scaleY: 0.3, opacity: 0.4 }}
            animate={{ scaleY: 1, opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.25 + index * 0.035, ease: [0.2, 0.8, 0.2, 1] }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-4 px-5 pt-3.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3.5 w-2 rounded-full bg-foreground" />
          Realizadas
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3.5 w-2 rounded-full bg-brand" />
          Próxima
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3.5 w-2 rounded-full border border-border bg-secondary" />
          Ainda por vir
        </span>
      </div>
    </Card>
  );
}
