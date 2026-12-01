"use client";

import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { cn } from "@/lib/utils";

import { formatCurrency, PAYMENT_METHOD_LABELS } from "../financeiro-formatters";
import type { FinancialDashboardSummary } from "../services/financeiro-dashboard.service";

interface Props {
  summary?: FinancialDashboardSummary;
  isLoading: boolean;
  hidden: boolean;
  startDate: string;
  endDate: string;
  /** Abre a lista nos lançamentos vencidos da aba indicada. */
  onShowOverdue: (kind: "income" | "expense") => void;
}

type DayPoint = { date: string; income: number; expense: number };

const METHOD_COLORS: Record<string, string> = {
  pix: "hsl(var(--success))",
  credit_card: "hsl(var(--info))",
  debit_card: "hsl(var(--info) / 0.6)",
  cash: "hsl(var(--warning))",
  bank_transfer: "hsl(var(--primary))",
  boleto: "hsl(var(--muted-foreground))",
  payment_link: "hsl(var(--primary) / 0.6)",
  other: "hsl(var(--muted-foreground) / 0.6)",
  uninformed: "hsl(var(--border-strong))",
};

const number = (value?: string | number) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Preenche todos os dias do período, mesmo os sem movimento. */
function fillDays(summary: FinancialDashboardSummary | undefined, startDate: string, endDate: string): DayPoint[] {
  const byDay = new Map((summary?.daily ?? []).map((row) => [String(row.date).slice(0, 10), row]));
  const days: DayPoint[] = [];
  const cursor = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  let guard = 0;
  while (cursor <= end && guard < 400) {
    const key = cursor.toISOString().slice(0, 10);
    const row = byDay.get(key);
    days.push({ date: key, income: number(row?.income), expense: number(row?.expense) });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return days;
}

function shortDate(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" })
    .format(new Date(`${iso}T12:00:00Z`))
    .replace(".", "");
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || values.every((value) => value === 0)) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values
    .map((value, index) => `${(index / (values.length - 1)) * 80},${26 - ((value - min) / span) * 22}`)
    .join(" ");
  return (
    <svg aria-hidden="true" width="80" height="28" className="absolute right-4 top-4 opacity-90">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function cumulative(values: number[]) {
  let total = 0;
  return values.map((value) => (total += value));
}

function Kpi({
  label,
  color,
  value,
  hidden,
  footer,
  spark,
}: {
  label: string;
  color: string;
  value: number;
  hidden: boolean;
  footer: React.ReactNode;
  spark?: number[];
}) {
  const [whole, cents] = formatCurrency(value, hidden).split(",");
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)] sm:p-5">
      <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.11em] text-muted-foreground">
        <span className="size-2 rounded-[3px]" style={{ background: color }} />
        {label}
      </p>
      {spark && !hidden && <Sparkline values={spark} color={color} />}
      <p className="mt-3 text-[26px] font-medium tabular-nums tracking-[-0.03em] text-foreground">
        {whole}
        {cents !== undefined && <span className="text-base text-muted-foreground">,{cents}</span>}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{footer}</div>
    </div>
  );
}

function Chip({ tone, children }: { tone: "success" | "info" | "warning" | "danger" | "muted"; children: React.ReactNode }) {
  const tones = {
    success: "bg-success-soft text-success",
    info: "bg-info-soft text-info",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    muted: "bg-secondary text-muted-foreground",
  };
  return <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-medium", tones[tone])}>{children}</span>;
}

function CashFlowChart({ days, hidden }: { days: DayPoint[]; hidden: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const height = 220;
  const pad = { left: 8, right: 8, top: 16, bottom: 28 };
  const max = Math.max(...days.map((day) => Math.max(day.income, day.expense)), 1);
  const x = (index: number) => pad.left + ((width - pad.left - pad.right) / Math.max(days.length, 1)) * (index + 0.5);
  const y = (value: number) => pad.top + (1 - value / max) * (height - pad.top - pad.bottom);
  const labels = days.length > 1 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : [0];
  const empty = days.every((day) => day.income === 0 && day.expense === 0);
  const active = hover !== null ? days[hover] : null;

  return (
    <div className="relative px-3 pt-2 sm:px-4">
      {empty && (
        <p className="absolute inset-0 z-10 grid place-items-center text-sm text-muted-foreground">
          Nenhum pagamento registrado no período.
        </p>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={cn("block h-[220px] w-full", empty && "opacity-40")}
        preserveAspectRatio="none"
        role="img"
        aria-label="Entradas e saídas pagas por dia no período, em barras"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const ratio = (event.clientX - rect.left) / rect.width;
          setHover(Math.max(0, Math.min(days.length - 1, Math.floor(ratio * days.length))));
        }}
      >
        {[0.25, 0.5, 0.75, 1].map((step) => (
          <line
            key={step}
            x1={pad.left}
            x2={width - pad.right}
            y1={y(max * step)}
            y2={y(max * step)}
            stroke="hsl(var(--border))"
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {days.map((day, index) => {
          const slot = (width - pad.left - pad.right) / days.length;
          const barWidth = Math.max(2, Math.min(14, slot * 0.34));
          const center = pad.left + slot * (index + 0.5);
          const base = y(0);
          return (
            <g key={day.date} opacity={hover === null || hover === index ? 1 : 0.45}>
              {day.income > 0 && (
                <rect
                  x={center - barWidth - 1}
                  y={y(day.income)}
                  width={barWidth}
                  height={base - y(day.income)}
                  rx={Math.min(3, barWidth / 2)}
                  fill="hsl(var(--success))"
                />
              )}
              {day.expense > 0 && (
                <rect
                  x={center + 1}
                  y={y(day.expense)}
                  width={barWidth}
                  height={base - y(day.expense)}
                  rx={Math.min(3, barWidth / 2)}
                  fill="hsl(var(--danger))"
                />
              )}
            </g>
          );
        })}
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="hsl(var(--border-strong))" vectorEffect="non-scaling-stroke" />
        {hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={pad.top}
            y2={height - pad.bottom}
            stroke="hsl(var(--muted-foreground))"
            strokeOpacity="0.4"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {labels.map((index) => (
          <text
            key={index}
            x={x(index)}
            y={height - 8}
            textAnchor={index === 0 ? "start" : index === days.length - 1 ? "end" : "middle"}
            fill="hsl(var(--muted-foreground))"
            fontSize="11"
            className="font-mono"
          >
            {days[index] ? shortDate(days[index].date) : ""}
          </text>
        ))}
      </svg>
      {active && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-20 rounded-lg bg-foreground px-2.5 py-1.5 text-[11.5px] text-background shadow-lg"
          style={{ left: `clamp(8px, calc(${((hover + 0.5) / Math.max(days.length, 1)) * 100}% - 60px), calc(100% - 170px))` }}
        >
          <span className="block opacity-70">{shortDate(active.date)}</span>
          <b className="font-medium tabular-nums">
            +{formatCurrency(active.income, hidden)} · −{formatCurrency(active.expense, hidden)}
          </b>
        </div>
      )}
    </div>
  );
}

export function FinanceiroOverview({ summary, isLoading, hidden, startDate, endDate, onShowOverdue }: Props) {
  const days = useMemo(() => fillDays(summary, startDate, endDate), [summary, startDate, endDate]);

  if (isLoading) {
    return (
      <div className="grid gap-3.5">
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="h-[118px] animate-pulse rounded-2xl bg-secondary" />
          ))}
        </div>
        <div className="h-[340px] animate-pulse rounded-2xl bg-secondary" />
      </div>
    );
  }

  const received = number(summary?.received);
  const receivable = number(summary?.receivable);
  const payable = number(summary?.payable);
  const paidExpenses = number(summary?.paid_expenses);
  const overdue = number(summary?.overdue);
  const projected = number(summary?.projected_balance);
  const receivedCount = summary?.received_count ?? 0;
  const overdueCount = (summary?.overdue_receivable_count ?? 0) + (summary?.overdue_payable_count ?? 0);
  const methods = (summary?.by_payment_method ?? []).filter((row) => number(row.amount) > 0);
  const methodsTotal = methods.reduce((total, row) => total + number(row.amount), 0);
  const incomeSeries = cumulative(days.map((day) => day.income));
  const expenseSeries = cumulative(days.map((day) => day.expense));

  return (
    <div className="grid gap-3.5">
      {overdue > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning/30 bg-[linear-gradient(90deg,hsl(var(--warning-soft)),hsl(var(--card))_65%)] px-4 py-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-warning-soft text-warning">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {overdueCount} {overdueCount === 1 ? "lançamento vencido soma" : "lançamentos vencidos somam"}{" "}
              {formatCurrency(overdue, hidden)}
            </p>
            <p className="text-xs text-muted-foreground">
              Confira as cobranças em aberto e envie um lembrete pelo módulo de Comunicações.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onShowOverdue(
                (summary?.overdue_receivable_count ?? 0) > 0 || (summary?.overdue_payable_count ?? 0) === 0
                  ? "income"
                  : "expense",
              )
            }
            className="h-9 rounded-full border border-border bg-card px-4 text-[13px] font-medium transition hover:bg-secondary"
          >
            Ver pendentes
          </button>
        </div>
      )}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Recebido"
          color="hsl(var(--success))"
          value={received}
          hidden={hidden}
          spark={incomeSeries}
          footer={
            <>
              <Chip tone="success">{receivedCount} pagamento{receivedCount === 1 ? "" : "s"}</Chip>
              no período
            </>
          }
        />
        <Kpi
          label="A receber"
          color="hsl(var(--info))"
          value={receivable}
          hidden={hidden}
          footer={
            <>
              <Chip tone="info">
                {summary?.receivable_count ?? 0} cobrança{summary?.receivable_count === 1 ? "" : "s"}
              </Chip>
              em aberto
            </>
          }
        />
        <Kpi
          label="A pagar"
          color="hsl(var(--danger))"
          value={payable}
          hidden={hidden}
          spark={expenseSeries}
          footer={
            <>
              <Chip tone="muted">{summary?.payable_count ?? 0} conta{summary?.payable_count === 1 ? "" : "s"}</Chip>
              pagas: {formatCurrency(paidExpenses, hidden)}
            </>
          }
        />
        <Kpi
          label="Saldo projetado"
          color="hsl(var(--primary))"
          value={projected}
          hidden={hidden}
          footer={
            overdue > 0 ? (
              <>
                <Chip tone="warning">{formatCurrency(overdue, hidden)} vencido</Chip>
                entradas − saídas
              </>
            ) : (
              "Entradas e saídas, pagas e pendentes"
            )
          }
        />
      </div>

      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)]">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
            <div>
              <h2 className="text-sm font-semibold">Entradas e saídas</h2>
              <p className="text-xs text-muted-foreground">Pagamentos por dia no período · passe o mouse para ver os valores</p>
            </div>
            <div className="flex gap-3.5 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-success" /> Entradas
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-danger" /> Saídas
              </span>
            </div>
          </div>
          <CashFlowChart days={days} hidden={hidden} />
          <dl className="grid grid-cols-2 border-t border-border sm:grid-cols-4">
            {[
              ["Ticket médio", receivedCount ? formatCurrency(received / receivedCount, hidden) : "—"],
              ["Saídas pagas", formatCurrency(paidExpenses, hidden)],
              ["Saldo do caixa", formatCurrency(received - paidExpenses, hidden)],
              ["Vencido", formatCurrency(overdue, hidden)],
            ].map(([label, value], index) => (
              <div key={label} className={cn("px-4 py-3 sm:px-5", index > 0 && "sm:border-l", index % 2 === 1 && "border-l", index > 1 && "border-t sm:border-t-0", "border-border")}>
                <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
                <dd className={cn("text-[15px] font-medium tabular-nums", label === "Vencido" && overdue > 0 && "text-danger")}>{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="grid content-start gap-3.5">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)] sm:p-5">
            <h2 className="text-sm font-semibold">Como você recebeu</h2>
            <p className="text-xs text-muted-foreground">Formas de pagamento no período</p>
            <p className="mt-3 text-2xl font-medium tabular-nums tracking-[-0.03em]">{formatCurrency(received, hidden)}</p>
            {methods.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Nenhum recebimento no período.</p>
            ) : (
              <>
                <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                  {methods.map((row) => (
                    <span
                      key={row.method}
                      style={{ flex: number(row.amount), background: METHOD_COLORS[row.method] ?? METHOD_COLORS.other }}
                    />
                  ))}
                </div>
                <ul className="mt-3 grid gap-1.5 text-[13px]">
                  {methods.map((row) => (
                    <li key={row.method} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <span className="size-2 rounded-full" style={{ background: METHOD_COLORS[row.method] ?? METHOD_COLORS.other }} />
                        {row.method === "uninformed" ? "Não informado" : (PAYMENT_METHOD_LABELS[row.method] ?? row.method)}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {methodsTotal ? `${Math.round((number(row.amount) / methodsTotal) * 100)}%` : ""}{" "}
                        <b className="font-medium text-foreground">{formatCurrency(row.amount, hidden)}</b>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)] sm:p-5">
            <h2 className="text-sm font-semibold">Em aberto</h2>
            <p className="text-xs text-muted-foreground">O que ainda vai entrar e sair</p>
            <ul className="mt-3 grid gap-2.5 text-[13px]">
              {[
                ["A receber", receivable, "hsl(var(--info))"],
                ["A pagar", payable, "hsl(var(--danger))"],
                ["Já vencido", overdue, "hsl(var(--warning))"],
              ].map(([label, value, color]) => {
                const max = Math.max(receivable, payable, overdue, 1);
                return (
                  <li key={label as string}>
                    <div className="flex justify-between">
                      <span>{label as string}</span>
                      <b className="font-medium tabular-nums">{formatCurrency(value as number, hidden)}</b>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${((value as number) / max) * 100}%`, background: color as string }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
