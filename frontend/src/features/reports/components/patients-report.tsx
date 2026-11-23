"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { cn } from "@/lib/utils";

import type { PatientsReport } from "../types";
import { AreaTrend, ColumnChart, Gauge, RankBars } from "./report-charts";
import {
  EmptyChart,
  formatInt,
  formatPercent,
  growX,
  initials,
  Kpi,
  KpiRow,
  Panel,
  Ring,
  shortMonth,
  Sparkline,
  stagger,
  toNumber,
} from "./report-kit";

const RISK_OPTIONS = ["15", "30", "60", "90"] as const;
const AVATAR_TONES = ["bg-info-soft text-info", "bg-warning-soft text-warning", "bg-success-soft text-success", "bg-primary-soft text-primary"];

function RiskList({ data, riskDays }: { data: PatientsReport; riskDays: number }) {
  const rows = [...data.risk.results].sort((a, b) => b.days_without_appointment - a.days_without_appointment);
  if (!rows.length) return <EmptyChart message={`Nenhum paciente ativo está há mais de ${riskDays} dias sem sessão.`} />;
  const scale = Math.max(90, ...rows.map((row) => row.days_without_appointment));
  return (
    <div className="grid">
      <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_150px_minmax(0,1fr)] gap-3.5 rounded-[10px] bg-secondary px-2 py-2 text-xs text-muted-foreground md:grid">
        <span>Paciente</span>
        <span>Profissional</span>
        <span>Sem sessão</span>
        <span>Contato</span>
      </div>
      <ul>
        {rows.map((row, index) => {
          const late = row.days_without_appointment >= 60;
          return (
            <li
              key={row.id}
              className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-3.5 border-b border-border px-2 py-2.5 text-[13.5px] last:border-b-0 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_150px_minmax(0,1fr)]"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={cn("grid size-[30px] shrink-0 place-items-center rounded-full text-xs font-semibold", AVATAR_TONES[index % AVATAR_TONES.length])}
                >
                  {initials(row.patient)}
                </span>
                <Link href={`/dashboard/patients/${row.id}`} className="truncate hover:underline">
                  {row.patient}
                </Link>
              </span>
              <span className="hidden truncate text-muted-foreground md:block">{row.professional}</span>
              <span className="grid gap-1.5">
                <span className={cn("font-mono text-xs", late ? "text-danger" : "text-warning")}>
                  {row.days_without_appointment} dias
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                  <i
                    className={cn("block h-full rounded-full", growX, late ? "bg-danger" : "bg-warning")}
                    style={{ width: `${Math.min(100, (row.days_without_appointment / scale) * 100)}%`, ...stagger(index, 0.35, 0.06) }}
                  />
                </span>
              </span>
              <span className="hidden truncate text-muted-foreground md:block">{row.contact || "Sem contato"}</span>
            </li>
          );
        })}
      </ul>
      {data.risk.count > rows.length && (
        <p className="pt-3 text-xs text-muted-foreground">
          Mostrando {rows.length} de {data.risk.count}. Exporte o CSV para ver a lista completa.
        </p>
      )}
    </div>
  );
}

export function PatientsReportView({
  data,
  riskDays,
  onRiskDays,
}: {
  data: PatientsReport;
  riskDays: number;
  onRiskDays: (value: number) => void;
}) {
  const newByMonth = data.charts.new_patients_by_month.map((item) => ({
    label: shortMonth(item.label),
    value: toNumber(item.value),
  }));
  const active = toNumber(data.charts.active_vs_inactive.find((item) => item.label === "Ativos")?.value);
  const inactive = toNumber(data.charts.active_vs_inactive.find((item) => item.label === "Inativos")?.value);
  const base = active + inactive;
  const ages = data.charts.age_distribution.map((item) => ({ label: item.label, value: toNumber(item.value) }));
  const peakAge = ages.reduce((best, item) => (item.value > best.value ? item : best), ages[0] ?? { label: "", value: 0 });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <KpiRow>
        <Kpi
          label="Pacientes ativos"
          value={data.kpis.active_patients}
          format={formatInt}
          note={base ? `de ${formatInt(base)} cadastrados` : "nenhum cadastro"}
          side={base ? <Ring ratio={active / base} color="hsl(var(--success))" /> : null}
        />
        <Kpi
          label="Novos no período"
          value={data.kpis.new_patients}
          format={formatInt}
          note="cadastrados no período"
          side={<Sparkline values={newByMonth.map((item) => item.value)} color="hsl(var(--brand))" />}
        />
        <Kpi
          label="Risco de evasão"
          value={data.kpis.evasion_risk}
          format={formatInt}
          tone={data.kpis.evasion_risk > 0 ? "warn" : undefined}
          note={`ativos sem sessão há ${riskDays}+ dias`}
          side={
            data.kpis.evasion_risk > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-xs text-warning">
                <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                Atenção
              </span>
            ) : null
          }
        />
        <Kpi
          label="Retenção"
          value={data.kpis.retention_rate}
          format={formatPercent}
          note="ativos com sessão no período"
          side={<Ring ratio={data.kpis.retention_rate / 100} color="hsl(var(--info))" />}
        />
      </KpiRow>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-12">
        <Panel
          title="Novos pacientes por mês"
          description={newByMonth.length > 1 ? "Cadastros feitos em cada mês do período" : "Escolha um período maior para ver a tendência"}
          className="xl:col-span-8"
          action={
            <span className="inline-flex h-[30px] items-center gap-1 rounded-full border border-border px-3 text-[13px] text-muted-foreground">
              <b className="font-medium text-foreground">{formatInt(data.kpis.new_patients)}</b> no período
            </span>
          }
        >
          {newByMonth.length > 1 ? (
            <AreaTrend data={newByMonth} ariaLabel="Novos pacientes por mês" unit="Novos" />
          ) : (
            // Um mês só não forma linha: mostramos a coluna e sugerimos ampliar o período.
            <div className="pb-6">
              <ColumnChart data={newByMonth} ariaLabel="Novos pacientes no mês" unit="Novos" />
            </div>
          )}
        </Panel>

        <Panel title="Ativos e inativos" description="Base atual de pacientes" className="xl:col-span-4">
          {base ? (
            <>
              <Gauge ratio={active / base} label={formatPercent((active / base) * 100)} caption="em acompanhamento" />
              <div className="mt-3 flex justify-center gap-3.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <i aria-hidden="true" className="size-[9px] rounded-[3px] bg-success" />
                  Ativos {formatInt(active)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i aria-hidden="true" className="size-[9px] rounded-[3px] border border-border-strong bg-secondary" />
                  Inativos {formatInt(inactive)}
                </span>
              </div>
            </>
          ) : (
            <EmptyChart message="Nenhum paciente cadastrado ainda." />
          )}
        </Panel>

        <Panel
          title="Faixa etária"
          description={peakAge?.value ? `Maior grupo: ${peakAge.label}${peakAge.label === "Sem data" ? "" : " anos"}` : "Idade calculada pela data de nascimento"}
          className="xl:col-span-6"
        >
          <div className="pb-6">
            <ColumnChart
              data={ages}
              ariaLabel="Pacientes por faixa etária"
              unit="Pacientes"
              tone="info"
              height={180}
              tipTitle={(item) => (item.label === "Sem data" ? "Sem data de nascimento" : `${item.label} anos`)}
            />
          </div>
        </Panel>

        <Panel title="Por profissional" description="Pacientes ativos de cada profissional" className="xl:col-span-6">
          <RankBars
            data={data.charts.patients_by_professional.map((item) => ({ label: item.label, value: toNumber(item.value) }))}
            format={formatInt}
          />
        </Panel>
      </div>

      <Panel
        title="Quem pode estar se afastando"
        description="Pacientes ativos sem sessão, do maior intervalo para o menor"
        action={
          <SegmentedTabs
            ariaLabel="Dias sem sessão"
            variant="filter"
            size="sm"
            value={String(riskDays) as (typeof RISK_OPTIONS)[number]}
            onChange={(value) => onRiskDays(Number(value))}
            items={RISK_OPTIONS.map((days) => ({ id: days, label: `${days}d` }))}
          />
        }
      >
        <RiskList data={data} riskDays={riskDays} />
      </Panel>
    </div>
  );
}
