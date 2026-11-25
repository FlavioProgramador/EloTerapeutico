"use client";

import { Clock } from "lucide-react";
import { useState } from "react";

import { SegmentedTabs } from "@/components/ui/segmented-tabs";

import type { AppointmentsReport } from "../types";
import { ColumnChart, RankBars, SegmentBreakdown, StackedColumns } from "./report-charts";
import {
  EmptyChart,
  formatInt,
  formatPercent,
  Kpi,
  KpiRow,
  Legend,
  moneyExactFormat,
  Panel,
  Ring,
  shortMonth,
  Sparkline,
  TableShell,
  toNumber,
} from "./report-kit";

/** Mesmos nomes e cores da legenda da agenda. */
const STATUS: Record<string, { label: string; className: string }> = {
  completed: { label: "Realizada", className: "bg-success" },
  confirmed: { label: "Confirmada", className: "bg-brand" },
  scheduled: { label: "Sem confirmação", className: "bg-warning" },
  missed: { label: "Faltou", className: "bg-danger" },
  cancelled: { label: "Cancelada", className: "bg-border-strong" },
  rescheduled: { label: "Remarcada", className: "bg-info" },
};

const MONTH_SERIES = [
  { key: "completed", label: "Realizadas", className: "bg-success" },
  { key: "missed", label: "Faltas", className: "bg-danger" },
  { key: "cancelled", label: "Canceladas", className: "bg-border-strong" },
];

const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function BusyHours({ data }: { data: AppointmentsReport["charts"]["busy_hours"] }) {
  const points = data.map((item) => ({ label: item.label.split("-")[0], value: toNumber(item.value) }));
  const total = points.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <EmptyChart />;
  const peak = points.reduce((best, item) => (item.value > best.value ? item : best));
  const peakEnd = `${String(parseInt(peak.label, 10) + 2).padStart(2, "0")}h`;
  return (
    <>
      <ColumnChart
        data={points}
        ariaLabel="Sessões por faixa de horário"
        unit="Sessões"
        tipTitle={(item) => `${item.label} às ${String(parseInt(item.label, 10) + 2).padStart(2, "0")}h`}
      />
      <p className="mt-9 flex items-center gap-2 text-[13px] text-muted-foreground">
        <Clock aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>
          Pico entre <b className="font-medium text-foreground">{peak.label} e {peakEnd}</b>, com{" "}
          {Math.round((peak.value / total) * 100)}% das sessões.
        </span>
      </p>
    </>
  );
}

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/** Mapa de ocupação: dias da semana nas linhas, faixas de horário nas colunas. */
function Occupancy({ data }: { data: AppointmentsReport["charts"] }) {
  const grid = data.weekday_hours;
  if (!grid || grid.length === 0) return <BusyHours data={data.busy_hours} />;
  const labels = data.busy_hours.map((item) => item.label);
  const max = Math.max(1, ...grid.map((cell) => toNumber(cell.value)));
  const total = grid.reduce((sum, cell) => sum + toNumber(cell.value), 0);
  if (!total) return <EmptyChart />;
  const value = (weekday: number, label: string) =>
    toNumber(grid.find((cell) => cell.weekday === weekday && cell.label === label)?.value);
  // Domingo só aparece quando houve atendimento.
  const days = WEEKDAYS.map((name, index) => ({ name, index })).filter(
    (day) => day.index < 6 || labels.some((label) => value(day.index, label) > 0),
  );
  const peak = grid.reduce((best, cell) => (toNumber(cell.value) > toNumber(best.value) ? cell : best));

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] border-separate border-spacing-1 text-[11px] text-muted-foreground" aria-label="Sessões por dia da semana e horário">
          <thead>
            <tr>
              <th className="w-10" />
              {labels.map((label) => (
                <th key={label} scope="col" className="font-mono font-normal">
                  {label.split("-")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.name}>
                <th scope="row" className="pr-1 text-left font-normal">
                  {day.name}
                </th>
                {labels.map((label) => {
                  const count = value(day.index, label);
                  const strength = count / max;
                  return (
                    <td key={label} className="p-0">
                      <span
                        title={`${day.name}, ${label}: ${count} ${count === 1 ? "sessão" : "sessões"}`}
                        className="block h-6 rounded-[6px]"
                        style={{
                          background: count
                            ? `color-mix(in srgb, hsl(var(--primary)) ${Math.round(20 + strength * 75)}%, hsl(var(--secondary)))`
                            : "hsl(var(--secondary))",
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 flex items-center gap-2 text-[13px] text-muted-foreground">
        <Clock aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>
          Horário mais cheio:{" "}
          <b className="font-medium text-foreground">
            {WEEKDAYS[peak.weekday]?.toLowerCase()}, {peak.label.replace("-", " às ")}
          </b>{" "}
          ({toNumber(peak.value)} {toNumber(peak.value) === 1 ? "sessão" : "sessões"}).
        </span>
      </p>
    </>
  );
}

function WhereAndHow({ data }: { data: AppointmentsReport }) {
  const [group, setGroup] = useState<"room" | "insurance">("room");
  const points = (group === "room" ? data.charts.by_room : data.charts.by_insurance).map((item) => ({
    label: item.label,
    value: toNumber(item.value),
  }));
  return (
    <Panel
      title="Onde e como"
      description="Sessões por sala e por convênio"
      className="xl:col-span-5"
      action={
        <SegmentedTabs
          ariaLabel="Agrupar sessões por"
          variant="filter"
          size="sm"
          value={group}
          onChange={setGroup}
          items={[
            { id: "room", label: "Sala" },
            { id: "insurance", label: "Convênio" },
          ]}
        />
      }
    >
      <RankBars key={group} data={points} format={formatInt} barClassName={group === "room" ? "bg-info" : "bg-brand"} />
    </Panel>
  );
}

export function AppointmentsReportView({ data }: { data: AppointmentsReport }) {
  const monthly = data.charts.monthly_evolution;
  const totals = monthly.map((row) => row.completed + row.cancelled + row.missed);
  const completed = monthly.reduce((sum, row) => sum + row.completed, 0);
  const cancelled = monthly.reduce((sum, row) => sum + row.cancelled, 0);
  const missed = monthly.reduce((sum, row) => sum + row.missed, 0);
  const status = data.charts.status_distribution.map((item) => ({
    label: STATUS[item.key ?? ""]?.label ?? item.label,
    value: toNumber(item.value),
    className: STATUS[item.key ?? ""]?.className ?? "bg-border-strong",
  }));
  const statusTotal = status.reduce((sum, item) => sum + item.value, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <KpiRow>
        <Kpi
          label="Atendimentos"
          value={data.kpis.total}
          format={formatInt}
          note="realizados, cancelados e faltas"
          side={<Sparkline values={totals} color="hsl(var(--brand))" />}
        />
        <Kpi
          label="Comparecimento"
          value={data.kpis.attendance_rate}
          format={formatPercent}
          note={`${formatInt(completed)} ${completed === 1 ? "sessão realizada" : "sessões realizadas"}`}
          side={<Ring ratio={data.kpis.attendance_rate / 100} color="hsl(var(--success))" />}
        />
        <Kpi
          label="Cancelamentos"
          value={data.kpis.cancellation_rate}
          format={formatPercent}
          note={`${formatInt(cancelled)} no período`}
          side={<Ring ratio={data.kpis.cancellation_rate / 100} color="hsl(var(--border-strong))" />}
        />
        <Kpi
          label="Faltas"
          value={data.kpis.miss_rate}
          format={formatPercent}
          note={`${formatInt(missed)} sem aviso`}
          side={<Ring ratio={data.kpis.miss_rate / 100} color="hsl(var(--danger))" />}
        />
      </KpiRow>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-12">
        <Panel
          title="Evolução mensal"
          description={
            monthly.length > 1
              ? "Realizadas, faltas e canceladas por mês"
              : "Escolha um período maior para comparar os meses"
          }
          className="xl:col-span-8"
        >
          <div className="mb-3">
            <Legend items={MONTH_SERIES} />
          </div>
          <StackedColumns
            ariaLabel="Sessões por mês"
            series={MONTH_SERIES}
            rows={monthly.map((row) => ({
              label: shortMonth(row.label),
              values: { completed: row.completed, cancelled: row.cancelled, missed: row.missed },
            }))}
          />
        </Panel>

        <Panel
          title="Situação das sessões"
          description={`${formatInt(statusTotal)} ${statusTotal === 1 ? "sessão" : "sessões"} no período`}
          className="xl:col-span-4"
        >
          <SegmentBreakdown data={status} ariaLabel="Sessões por situação" format={formatInt} />
        </Panel>

        <Panel title="Ocupação da agenda" description="Sessões por dia da semana e faixa de horário" className="xl:col-span-7">
          <Occupancy data={data.charts} />
        </Panel>

        <WhereAndHow data={data} />
      </div>

      <Panel title="Atendimentos do período" description={`${formatInt(data.table.count)} no total`}>
        {data.table.results.length === 0 ? (
          <EmptyChart message="Nenhum atendimento no período escolhido." />
        ) : (
          <TableShell>
            <thead className="bg-secondary text-xs text-muted-foreground">
              <tr>
                <th className="px-4">Data</th>
                <th>Horário</th>
                <th>Paciente</th>
                <th>Profissional</th>
                <th>Situação</th>
                <th>Sala</th>
                <th>Convênio</th>
                <th className="pr-4 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.table.results.map((row) => (
                <tr key={row.id} className="transition-colors hover:bg-secondary/60">
                  <td className="px-4 font-medium">{dateFormat.format(new Date(`${row.date}T12:00:00`))}</td>
                  <td className="font-mono text-xs">{timeFormat.format(new Date(row.start_time))}</td>
                  <td>{row.patient}</td>
                  <td>{row.professional}</td>
                  <td>
                    <span className="inline-flex items-center gap-1.5">
                      <i aria-hidden="true" className={`size-[7px] rounded-full ${STATUS[row.status]?.className ?? "bg-border-strong"}`} />
                      {STATUS[row.status]?.label ?? row.status_display}
                    </span>
                  </td>
                  <td>{row.room}</td>
                  <td>{row.insurance}</td>
                  <td className="pr-4 text-right tabular-nums">{moneyExactFormat.format(toNumber(row.amount))}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Panel>
    </div>
  );
}
