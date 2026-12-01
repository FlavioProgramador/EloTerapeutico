"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { Cake, UsersRound } from "lucide-react";

import { StatCard } from "@/components/ui/stat-card";
import { useOrganization } from "@/contexts/organization";
import { roleCan } from "@/features/organizations/capabilities";
import { reportsService } from "@/features/reports/report-service";
import type { PatientsReport } from "@/features/reports/types";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

import type { PatientPageData } from "./patient-list-config";
import type { PatientListItem } from "./patient-list-item";
import { patientInitials } from "./patient-list-config";

interface Props {
  total: number;
  active: number;
  birthdays: number;
  loading: boolean;
}

const RISK_DAYS = 30;
const monthName = new Intl.DateTimeFormat("pt-BR", { month: "short" });
const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

const tile =
  "relative flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-border bg-card p-[18px] shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)]";

/** Rótulo dos indicadores: caixa-alta discreta com o ponto de cor do indicador. */
function TileLabel({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.11em] text-muted-foreground">
      <i aria-hidden="true" className="size-2 rounded-[3px]" style={{ background: color }} />
      {children}
    </span>
  );
}

/** "11/2026" → "nov". */
function shortMonth(label: string) {
  const [month, year] = label.split("/").map(Number);
  if (!month || !year) return label;
  return monthName.format(new Date(year, month - 1, 1)).replace(".", "");
}

function isoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function usePatientsReport() {
  const { activeMembership } = useOrganization();
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  return useQuery({
    queryKey: ["patients", "insights", isoDate(start)],
    queryFn: () =>
      reportsService.patients({
        start_date: isoDate(start),
        end_date: isoDate(today),
        risk_days: RISK_DAYS,
        page_size: 5,
      }) as Promise<PatientsReport>,
    // Sem permissão de relatórios (ex.: recepção) nem pedimos: mostramos os números simples.
    enabled: roleCan(activeMembership?.role, "reports.view"),
    retry: false,
    staleTime: 60_000,
  });
}

function useBirthdays() {
  return useQuery({
    queryKey: ["patients", "birthday-preview"],
    queryFn: () =>
      api
        .get<PatientPageData>("patients/?birthdays=true&page=1&page_size=3")
        .then((response) => response.data.results as PatientListItem[]),
    staleTime: 60_000,
  });
}

function NewPatientsBars({ points }: { points: PatientsReport["charts"]["new_patients_by_month"] }) {
  const reduce = useReducedMotion();
  const values = points.slice(-6);
  const max = Math.max(1, ...values.map((point) => Number(point.value) || 0));
  return (
    <div className="mt-auto flex h-[78px] items-end gap-1.5 pt-2.5" role="img" aria-label="Novos pacientes por mês">
      {values.map((point, index) => {
        const value = Number(point.value) || 0;
        const last = index === values.length - 1;
        return (
          <div key={point.label} className="grid flex-1 justify-items-center gap-1" title={`${value} em ${shortMonth(point.label)}`}>
            <motion.i
              className={cn("block w-full max-w-7 origin-bottom rounded-[7px_7px_3px_3px]", last ? "bg-primary" : "bg-border-strong")}
              style={{ height: Math.max(4, (value / max) * 48) }}
              initial={reduce ? false : { scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.7, delay: 0.2 + index * 0.06, ease: [0.2, 0.8, 0.2, 1] }}
            />
            <span className="font-mono text-xs text-muted-foreground">{shortMonth(point.label)}</span>
          </div>
        );
      })}
    </div>
  );
}

function ActiveRing({ active, total }: { active: number; total: number }) {
  const reduce = useReducedMotion();
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const ratio = total ? active / total : 0;
  return (
    <div className="relative mx-auto mt-1 h-28 w-28">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="hsl(var(--border-strong))" strokeWidth="12" />
        <motion.circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="hsl(var(--success))"
          strokeWidth="12"
          strokeLinecap="round"
          initial={reduce ? false : { strokeDasharray: `0 ${circumference}` }}
          animate={{ strokeDasharray: `${Math.max(0, ratio * circumference - (ratio < 1 ? 4 : 0))} ${circumference}` }}
          transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <b className="text-[22px] font-medium tracking-[-0.03em]">{Math.round(ratio * 100)}%</b>
        <span className="text-xs text-muted-foreground">
          {active} de {total}
        </span>
      </div>
    </div>
  );
}

function Birthdays({ count, loading }: { count: number; loading: boolean }) {
  const birthdays = useBirthdays();
  const items = (birthdays.data ?? []).filter((item) => item.birth_date);
  return (
    <article className={tile}>
      <div className="flex items-start justify-between gap-2 text-[13px] text-muted-foreground">
        <TileLabel color="hsl(var(--info))">Aniversariantes</TileLabel>
        <Cake aria-hidden="true" className="h-4 w-4" />
      </div>
      <span className="text-[32px] font-medium leading-tight tracking-[-0.045em] tabular-nums">{loading ? "—" : count}</span>
      <span className="text-[12.5px] text-muted-foreground">Neste mês</span>
      {items.length > 0 && (
        <ul className="mt-auto grid gap-1.5 pt-2.5">
          {items.map((item) => (
            <li key={item.id} className="flex justify-between gap-2 text-[13px]">
              <span className="truncate">{item.display_name}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {dayMonth.format(new Date(`${item.birth_date}T12:00:00`))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function PatientMetricsReference(props: Props) {
  const report = usePatientsReport();
  const data = report.data;
  const inactive = Math.max(0, props.total - props.active);

  // Sem acesso ao relatório (recepção, por exemplo): os números simples de antes.
  if (report.isError || (!report.isLoading && !data)) {
    return (
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-3" aria-label="Indicadores de pacientes">
        <StatCard label="Pacientes ativos" value={props.active} detail="Em acompanhamento" icon={UsersRound} loading={props.loading} />
        <StatCard label="Total cadastrado" value={props.total} detail="Inclui inativos e altas" icon={UsersRound} loading={props.loading} />
        <Birthdays count={props.birthdays} loading={props.loading} />
      </section>
    );
  }

  const newThisPeriod = data?.charts.new_patients_by_month.slice(-1)[0];
  const atRisk = data?.risk.results ?? [];

  return (
    <section
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]"
      aria-label="Indicadores de pacientes"
    >
      <article className={tile}>
        <div className="flex flex-wrap items-start justify-between gap-2 text-[13px] text-muted-foreground">
          <TileLabel color="hsl(var(--success))">Pacientes ativos</TileLabel>
          {newThisPeriod && Number(newThisPeriod.value) > 0 && (
            <span className="rounded-full bg-success-soft px-2 py-0.5 font-mono text-xs text-success">
              ↑ {newThisPeriod.value} {Number(newThisPeriod.value) === 1 ? "novo" : "novos"} este mês
            </span>
          )}
        </div>
        <span className="text-[34px] font-medium leading-tight tracking-[-0.045em] tabular-nums">
          {props.loading ? "—" : props.active}
        </span>
        <span className="text-[12.5px] text-muted-foreground">Novos pacientes por mês</span>
        {data ? (
          <NewPatientsBars points={data.charts.new_patients_by_month} />
        ) : (
          <div className="mt-auto h-[78px] animate-pulse rounded-xl bg-muted" />
        )}
      </article>

      <article className={tile}>
        <div className="flex items-start justify-between gap-2 text-[13px] text-muted-foreground">
          <TileLabel color="hsl(var(--success))">Ativos e inativos</TileLabel>
          <UsersRound aria-hidden="true" className="h-4 w-4" />
        </div>
        <ActiveRing active={props.active} total={props.total} />
        <div className="flex justify-center gap-3.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="size-[7px] rounded-full bg-success" />
            Ativos {props.active}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="size-[7px] rounded-full bg-border-strong" />
            Inativos {inactive}
          </span>
        </div>
      </article>

      <article className={tile}>
        <div className="flex items-start justify-between gap-2 text-[13px] text-muted-foreground">
          <TileLabel color="hsl(var(--warning))">Risco de evasão</TileLabel>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 font-mono text-xs text-warning">{RISK_DAYS}+ dias</span>
        </div>
        <span className="text-[34px] font-medium leading-tight tracking-[-0.045em] tabular-nums">
          {data ? data.kpis.evasion_risk : "—"}
        </span>
        <span className="text-[12.5px] text-muted-foreground">Ativos sem sessão marcada há mais de {RISK_DAYS} dias</span>
        {atRisk.length > 0 && (
          <div className="mt-auto flex items-center gap-2.5 pt-2.5">
            <span className="flex">
              {atRisk.slice(0, 3).map((row, index) => (
                <span
                  key={row.id}
                  title={row.patient}
                  className={cn(
                    "-ml-2 grid h-[30px] w-[30px] place-items-center rounded-full border-2 border-card text-xs font-semibold first:ml-0",
                    ["bg-info-soft text-info", "bg-warning-soft text-warning", "bg-success-soft text-success"][index % 3],
                  )}
                >
                  {patientInitials(row.patient)}
                </span>
              ))}
            </span>
            <Link href="/dashboard?view=reports" className="text-[13px] font-medium text-primary hover:underline">
              Ver quem são
            </Link>
          </div>
        )}
      </article>

      <Birthdays count={props.birthdays} loading={props.loading} />
    </section>
  );
}
