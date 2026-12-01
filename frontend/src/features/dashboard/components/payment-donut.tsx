"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { useId } from "react";

import type { OverviewPaymentMethod } from "../overview/types";
import { Card, CardHeader } from "./primitives";

const COLORS = [
  "hsl(var(--brand))",
  "hsl(var(--foreground))",
  "hsl(var(--success))",
  "hsl(var(--warning))",
  "hsl(var(--border-strong))",
];

/** Formas de pagamento do mês. Acima de 5, as menores viram "Outras". */
function group(methods: OverviewPaymentMethod[]) {
  const rows = methods.map((item) => ({ label: item.label, amount: Number(item.amount) || 0, count: item.count }));
  if (rows.length <= 5) return rows;
  const rest = rows.slice(4);
  return [
    ...rows.slice(0, 4),
    {
      label: "Outras",
      amount: rest.reduce((sum, item) => sum + item.amount, 0),
      count: rest.reduce((sum, item) => sum + item.count, 0),
    },
  ];
}

export function PaymentDonut({
  methods,
  formatMoney,
  hidden,
}: {
  methods: OverviewPaymentMethod[];
  formatMoney: (value: number) => string;
  hidden: boolean;
}) {
  const titleId = useId();
  const reduce = useReducedMotion();
  const rows = group(methods);
  const total = rows.reduce((sum, item) => sum + item.amount, 0);
  const payments = rows.reduce((sum, item) => sum + item.count, 0);
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const gap = rows.length > 1 ? 3 : 0;
  // Início de cada fatia ao longo do círculo (soma das anteriores).
  const starts = rows.map((_, index) =>
    rows.slice(0, index).reduce((sum, row) => sum + (row.amount / total) * circumference, 0),
  );

  return (
    <Card aria-labelledby={titleId} className="flex flex-col pb-[18px]">
      <CardHeader
        titleId={titleId}
        title="Como recebeu"
        description="Pagamentos confirmados neste mês"
        action={
          <Link href="/dashboard/financeiro" className="text-[13px] font-medium text-primary hover:underline">
            Financeiro
          </Link>
        }
      />
      {total === 0 ? (
        <p className="flex-1 px-5 pt-6 text-sm text-muted-foreground">
          Nenhum pagamento confirmado neste mês ainda.
        </p>
      ) : (
        <div className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-[18px] px-5 pt-4 sm:grid-cols-[140px_minmax(0,1fr)]">
          <div className="relative aspect-square w-full">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r={radius} fill="none" stroke="hsl(var(--secondary))" strokeWidth="14" />
              {rows.map((row, index) => {
                const length = Math.max(0, (row.amount / total) * circumference - gap);
                const dashOffset = -starts[index];
                return (
                  <motion.circle
                    key={row.label}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={COLORS[index]}
                    strokeWidth="14"
                    strokeDashoffset={dashOffset}
                    initial={reduce ? false : { strokeDasharray: `0 ${circumference}` }}
                    animate={{ strokeDasharray: `${length} ${circumference}` }}
                    transition={{ duration: 0.9, delay: 0.3 + index * 0.15, ease: [0.2, 0.8, 0.2, 1] }}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 grid place-content-center text-center">
              <b className="text-base font-medium tracking-[-0.03em] sm:text-lg">{formatMoney(total)}</b>
              <span className="text-xs text-muted-foreground">
                {payments} {payments === 1 ? "pagamento" : "pagamentos"}
              </span>
            </div>
          </div>
          <ul className="grid gap-2.5">
            {rows.map((row, index) => (
              <li key={row.label} className="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2 text-[13px]">
                <i aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLORS[index] }} />
                <span className="truncate">{row.label}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {hidden ? `${Math.round((row.amount / total) * 100)}%` : formatMoney(row.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
