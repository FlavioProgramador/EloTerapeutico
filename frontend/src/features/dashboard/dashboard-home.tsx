"use client";

import { useCallback, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Eye, EyeOff, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { roleCan } from "@/features/organizations/capabilities";
import { useTodayAppointments } from "@/features/agenda/hooks/use-agenda";
import { cn } from "@/lib/utils";

import { ActivityFeed } from "./components/activity-feed";
import { AttentionList, type AttentionItem } from "./components/attention-list";
import { FirstSteps } from "./components/first-steps";
import { KpiCard } from "./components/kpi-card";
import { MonthProgress } from "./components/month-progress";
import { PaymentDonut } from "./components/payment-donut";
import { compactNumber, HIDDEN_MONEY, money, moneyExact } from "./components/primitives";
import { TodayPanel } from "./components/today-panel";
import { TrendChart } from "./components/trend-chart";
import {
  availableMetrics,
  busiestWeekday,
  METRICS,
  PERIOD_OPTIONS,
  periodTotals,
  relativeChange,
  seriesFor,
  type MetricId,
} from "./overview/series";
import { FrontDeskHome } from "./front-desk-home";
import { greeting, longDate, percent, sentenceCase, shortTime } from "./overview/format";
import type { DashboardOverview, OverviewDays } from "./overview/types";
import { useDashboardOverview } from "./overview/use-overview";


const SETUP_DISMISSED_KEY = "dashboard-setup-dismissed";
const RECORDS_ROLES = new Set(["owner", "admin", "therapist"]);

function readDismissed(): boolean {
  try {
    return localStorage.getItem(SETUP_DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
}

function Story({ overview, formatMoney }: { overview: DashboardOverview; formatMoney: (value: number) => string }) {
  const span = PERIOD_OPTIONS.find((option) => option.days === overview.period.days)?.spoken ?? "No período";
  const overdue = overview.finances?.overdue.count ?? 0;
  const overdueText =
    overdue > 0 ? (
      <span className="font-medium text-danger">
        {overdue} {overdue === 1 ? "cobrança passou" : "cobranças passaram"} do vencimento
      </span>
    ) : null;

  if (overview.agenda) {
    const current = overview.agenda.daily.slice(overview.period.days);
    const done = current.reduce((sum, day) => sum + day.done, 0);
    const marked = current.reduce((sum, day) => sum + day.marked, 0);
    const busiest = busiestWeekday(overview);
    return (
      <p className="max-w-[64ch] text-[15px] text-muted-foreground [text-wrap:pretty]">
        {span} você realizou <b className="font-medium text-foreground tabular-nums">{done}</b>
        {marked > 0 && (
          <>
            {" "}das <b className="font-medium text-foreground tabular-nums">{marked}</b> sessões marcadas (
            {percent(done / marked)})
          </>
        )}
        {marked === 0 && " sessões"}.{busiest && ` ${sentenceCase(busiest)} foi o dia mais cheio`}
        {busiest && overdueText ? ", e " : busiest ? "." : " "}
        {overdueText}
        {overdueText && "."}
      </p>
    );
  }
  if (overview.finances) {
    const received = periodTotals(overview, "income").current;
    return (
      <p className="max-w-[64ch] text-[15px] text-muted-foreground">
        {span} o consultório recebeu <b className="font-medium text-foreground">{formatMoney(received)}</b>
        {overdueText ? <>, e {overdueText}.</> : "."}
      </p>
    );
  }
  return null;
}

function PeriodSwitch({ value, onChange }: { value: OverviewDays; onChange: (days: OverviewDays) => void }) {
  return (
    <div role="group" aria-label="Período" className="inline-flex rounded-full border border-border bg-secondary p-1">
      {PERIOD_OPTIONS.map((option) => (
        <button
          key={option.days}
          type="button"
          aria-pressed={value === option.days}
          aria-label={option.spoken}
          onClick={() => onChange(option.days)}
          className={cn(
            "relative h-8 rounded-full px-3.5 font-mono text-xs transition-colors",
            value === option.days ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {value === option.days && (
            <motion.span
              layoutId="period-thumb"
              className="absolute inset-0 rounded-full border border-border bg-card shadow-sm"
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
            />
          )}
          <span className="relative">{option.label}</span>
        </button>
      ))}
    </div>
  );
}

function ClinicHome() {
  const { user } = useAuth();
  const { activeMembership } = useOrganization();
  const reduce = useReducedMotion();
  const [days, setDays] = useState<OverviewDays>(30);
  const [picked, setPicked] = useState<MetricId | null>(null);
  const [showValues, setShowValues] = useState(false);
  const [dismissed, setDismissed] = useState(() => typeof window !== "undefined" && readDismissed());
  const now = useMemo(() => new Date(), []);

  const overview = useDashboardOverview(days);
  const canSchedule = overview.data ? overview.data.agenda !== null : true;
  const today = useTodayAppointments();

  const formatMoney = useCallback(
    (value: number) => (showValues ? money.format(value) : HIDDEN_MONEY),
    [showValues],
  );
  const formatCount = useCallback((value: number) => Math.round(value).toLocaleString("pt-BR"), []);

  const hideSetup = () => {
    try {
      localStorage.setItem(SETUP_DISMISSED_KEY, "true");
    } catch {
      // Sem armazenamento local: o aviso só some nesta visita.
    }
    setDismissed(true);
  };

  const data = overview.data;
  const metrics = data ? availableMetrics(data) : [];
  const metric: MetricId | null = picked && metrics.includes(picked) ? picked : (metrics[0] ?? null);
  const firstName = user?.full_name?.split(" ")[0];
  const role = activeMembership?.role ?? "therapist";

  const header = (
    <header className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
      <div>
        <p className="text-[13px] text-muted-foreground">{sentenceCase(longDate.format(now))}</p>
        <h1 className="mb-2.5 mt-1.5 text-[clamp(30px,3.4vw,44px)] font-medium leading-[1.04] tracking-[-0.035em] [text-wrap:balance]">
          {greeting(now)}
          {firstName ? (
            <>
              , <span className="font-serif text-[1.08em] italic tracking-[-0.01em]">{firstName}.</span>
            </>
          ) : (
            "."
          )}
        </h1>
        {data && <Story overview={data} formatMoney={formatMoney} />}
      </div>
      <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
        <PeriodSwitch value={days} onChange={setDays} />
        {data?.finances && (
          <Button
            variant="outline"
            size="sm"
            className="h-10 rounded-full px-4"
            aria-pressed={showValues}
            onClick={() => setShowValues((value) => !value)}
            leftIcon={showValues ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          >
            {showValues ? "Ocultar valores" : "Mostrar valores"}
          </Button>
        )}
      </div>
    </header>
  );

  if (overview.isLoading) {
    return (
      <div aria-busy="true" aria-label="Carregando visão geral" className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)] gap-5">
        <div className="h-28 w-full max-w-xl animate-pulse rounded-2xl bg-muted" />
        <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-[156px] animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
        <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="h-[420px] animate-pulse rounded-2xl bg-muted" />
          <div className="h-[420px] animate-pulse rounded-2xl bg-muted" />
        </div>
      </div>
    );
  }

  if (overview.isError || !data) {
    return (
      <div className="grid min-h-[28rem] place-items-center rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <div>
          <AlertTriangle aria-hidden="true" className="mx-auto h-8 w-8 text-warning" />
          <h1 className="mt-4 text-lg font-semibold">Não foi possível carregar a visão geral</h1>
          <p className="mt-2 text-sm text-muted-foreground">Verifique sua conexão e tente novamente.</p>
          <Button className="mt-5" onClick={() => overview.refetch()} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Tentar de novo
          </Button>
        </div>
      </div>
    );
  }

  const formatFor = (id: MetricId) => (METRICS[id].kind === "count" ? formatCount : formatMoney);
  const series = metric ? seriesFor(data, metric) : null;
  const totals = metric ? periodTotals(data, metric) : null;
  const change = totals ? relativeChange(totals.current, totals.prior) : null;

  const notes: Record<MetricId, string> = {
    done: "vs período anterior",
    missed: (() => {
      const missed = periodTotals(data, "missed").current;
      const done = periodTotals(data, "done").current;
      return missed + done ? `${percent(missed / (missed + done))} das marcadas` : "nenhuma no período";
    })(),
    income: "vs período anterior",
    pending: "em aberto hoje",
  };

  const attention: AttentionItem[] = [];
  if (data.finances && data.finances.overdue.count > 0) {
    const { count, amount } = data.finances.overdue;
    attention.push({
      id: "overdue",
      title: `${count} ${count === 1 ? "cobrança vencida" : "cobranças vencidas"}`,
      detail: `${showValues ? moneyExact.format(Number(amount)) : HIDDEN_MONEY} em aberto`,
      href: "/dashboard/financeiro",
      tone: "bad",
      icon: "alert",
    });
  }
  if (data.agenda?.patient_requests && data.agenda.patient_requests.count > 0) {
    const { count, items } = data.agenda.patient_requests;
    const first = items[0];
    attention.push({
      id: "patient-requests",
      title: `${count} ${count === 1 ? "paciente pediu" : "pacientes pediram"} retorno`,
      detail: items
        .slice(0, 3)
        .map(
          (item) =>
            `${item.patient.split(" ")[0]} ${item.response === "reschedule_requested" ? "quer remarcar" : "não vai"}`,
        )
        .join(", "),
      href: first ? `/dashboard/agenda?appointment=${first.id}` : "/dashboard/agenda",
      tone: "bad",
      icon: "clock",
    });
  }
  if (data.agenda && data.agenda.tomorrow_unconfirmed.count > 0) {
    const { count, items } = data.agenda.tomorrow_unconfirmed;
    attention.push({
      id: "unconfirmed",
      title: `${count} ${count === 1 ? "sessão de amanhã sem confirmação" : "sessões de amanhã sem confirmação"}`,
      detail: items
        .map((item) => `${item.patient.split(" ")[0]} às ${shortTime.format(new Date(item.start_time))}`)
        .join(", "),
      href: "/dashboard/agenda",
      tone: "warn",
      icon: "clock",
    });
  }
  if (data.plan?.max_patients && data.plan.patients / data.plan.max_patients >= 0.8) {
    attention.push({
      id: "plan",
      title: data.plan.patients >= data.plan.max_patients ? "Limite do plano atingido" : "Perto do limite do plano",
      detail: `${data.plan.patients} de ${data.plan.max_patients} pacientes no ${data.plan.name}`,
      href: "/dashboard/assinatura",
      tone: "brand",
      icon: "users",
    });
  }

  const rise = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 14 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.7, delay, ease: [0.2, 0.8, 0.2, 1] as const },
        };

  return (
    <div className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)] gap-5 pb-10">
      <motion.div {...rise(0)}>{header}</motion.div>

      {/* A configuração inicial é de quem administra o consultório, não da equipe. */}
      {!dismissed && roleCan(activeMembership?.role, "organization.manage_settings") && <FirstSteps onDismiss={hideSetup} />}

      {metric && (
        <section aria-label="Indicadores do período" className="grid grid-cols-2 gap-3 sm:gap-3.5 xl:grid-cols-4">
          {metrics.map((id, index) => {
            const definition = METRICS[id];
            const values = periodTotals(data, id);
            return (
              <motion.div key={id} className="min-w-0" {...rise(0.05 + index * 0.05)}>
                <KpiCard
                  label={definition.label}
                  value={values.current}
                  format={formatFor(id)}
                  change={relativeChange(values.current, values.prior)}
                  goodWhenDown={definition.goodWhenDown}
                  note={notes[id]}
                  spark={seriesFor(data, id).current}
                  selected={metric === id}
                  onSelect={() => setPicked(id)}
                />
              </motion.div>
            );
          })}
        </section>
      )}

      <div className={cn("grid items-stretch gap-3.5", canSchedule && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
        {metric && series && totals && (
          <motion.div className="flex min-w-0" {...rise(0.12)}>
            <div className="flex-1">
              <TrendChart
                title={METRICS[metric].title + (METRICS[metric].kind === "count" && days > 7 ? ", semana a semana" : "")}
                meaning={series.meaning}
                totalLabel={formatFor(metric)(totals.current)}
                changeLabel={
                  change === null
                    ? "sem dados no período anterior"
                    : `${change >= 0 ? "+" : "−"}${Math.abs(change * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% em relação ao período anterior`
                }
                dates={series.dates}
                current={series.current}
                prior={series.prior}
                days={days}
                formatValue={formatFor(metric)}
                formatAxis={(value) =>
                  METRICS[metric].kind === "count" ? String(Math.round(value)) : showValues ? compactNumber.format(value) : "•••"
                }
                animationKey={`${metric}-${days}`}
              />
            </div>
          </motion.div>
        )}
        {canSchedule && (
          <motion.div className="flex min-w-0 [&>*]:flex-1" {...rise(0.2)}>
            <TodayPanel items={today.data ?? []} canOpenRecords={RECORDS_ROLES.has(role)} />
          </motion.div>
        )}
      </div>

      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {data.agenda && (
          <motion.div className="grid min-w-0" {...rise(0.28)}>
            <MonthProgress marked={data.agenda.month.marked} done={data.agenda.month.done} />
          </motion.div>
        )}
        {data.finances && (
          <motion.div className="grid min-w-0" {...rise(0.34)}>
            <PaymentDonut methods={data.finances.payment_methods} formatMoney={formatMoney} hidden={!showValues} />
          </motion.div>
        )}
        <motion.div className="grid min-w-0 md:max-xl:col-span-full" {...rise(0.4)}>
          <AttentionList items={attention} />
        </motion.div>
      </div>

      <motion.div {...rise(0.46)}>
        <ActivityFeed items={data.activity} formatMoney={formatMoney} />
      </motion.div>
    </div>
  );
}

/** A recepção tem uma visão do dia; os demais papéis, a visão de desempenho do consultório. */
export function DashboardHome() {
  const { activeMembership } = useOrganization();
  return activeMembership?.role === "receptionist" ? <FrontDeskHome /> : <ClinicHome />;
}
