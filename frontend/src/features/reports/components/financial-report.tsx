"use client";

import { cn } from "@/lib/utils";

import type { FinancialReport } from "../types";
import { DonutBreakdown, StackedColumns, Waterfall, type WaterfallStep } from "./report-charts";
import {
  EmptyChart,
  formatMoney,
  formatPercent,
  formatThousands,
  initials,
  Kpi,
  KpiRow,
  Legend,
  moneyExactFormat,
  Panel,
  Ring,
  shortMonth,
  stagger,
  TableShell,
  toNumber,
} from "./report-kit";

const REVENUE_COLORS = [
  { color: "hsl(var(--brand))", className: "bg-brand" },
  { color: "hsl(var(--info))", className: "bg-info" },
  { color: "hsl(var(--success))", className: "bg-success" },
  { color: "hsl(var(--warning))", className: "bg-warning" },
  { color: "hsl(var(--danger))", className: "bg-danger" },
  { color: "hsl(var(--border-strong))", className: "bg-border-strong" },
];

const PROJECTION_SERIES = [
  { key: "monthly", label: "Mensalidades", className: "bg-brand" },
  { key: "packages", label: "Pacotes", className: "bg-brand/35" },
];

const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const AVATAR_TONES = ["bg-danger-soft text-danger", "bg-warning-soft text-warning", "bg-info-soft text-info", "bg-primary-soft text-primary"];

function ratio(part: number, whole: number) {
  return whole > 0 ? part / whole : 0;
}

export function FinancialReportView({ data }: { data: FinancialReport }) {
  const dre = {
    gross: toNumber(data.dre.gross_revenue),
    cancellations: toNumber(data.dre.cancellations),
    net: toNumber(data.dre.net_revenue),
    expenses: toNumber(data.dre.expenses),
    result: toNumber(data.dre.operational_result),
  };
  const steps: WaterfallStep[] = [
    { label: "Receita bruta", short: "Bruta", value: dre.gross, from: 0, to: dre.gross, className: "bg-brand" },
    { label: "Cancelamentos", short: "Cancel.", value: -dre.cancellations, from: dre.net, to: dre.gross, className: "bg-danger/85" },
    { label: "Receita líquida", short: "Líquida", value: dre.net, from: 0, to: dre.net, className: "bg-info" },
    { label: "Despesas", value: -dre.expenses, from: dre.result, to: dre.net, className: "bg-danger/85" },
    {
      label: "Resultado",
      value: dre.result,
      from: 0,
      to: dre.result,
      className: dre.result >= 0 ? "bg-success" : "bg-danger",
    },
  ];
  const margin = ratio(dre.result, dre.gross) * 100;

  const monthly = toNumber(data.projection.monthly_active);
  const packageSlice = toNumber(data.projection.package_remaining) / 3;
  const projection = data.projection.series.map((item) => ({
    label: shortMonth(item.label),
    values: { monthly, packages: packageSlice },
  }));

  const revenue = [...data.revenue_by_insurance]
    .map((item) => ({ label: item.label, value: toNumber(item.value) }))
    .sort((a, b) => b.value - a.value)
    .map((item, index) => ({ ...item, ...REVENUE_COLORS[index % REVENUE_COLORS.length] }));
  const revenueTotal = revenue.reduce((sum, item) => sum + item.value, 0);

  const debts = [...data.delinquency_by_patient].sort((a, b) => b.days_overdue - a.days_overdue);
  const overdue = toNumber(data.kpis.overdue_value);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <KpiRow>
        <Kpi
          label="Resultado operacional"
          value={dre.result}
          format={formatMoney}
          tone={dre.result >= 0 ? "good" : "bad"}
          note={dre.gross ? `${formatPercent(margin)} da receita bruta` : "sem receita no período"}
          side={dre.gross ? <Ring ratio={Math.max(0, margin) / 100} color="hsl(var(--success))" /> : null}
        />
        <Kpi
          label="Receita prevista"
          value={toNumber(data.kpis.projected_revenue_3m)}
          format={formatMoney}
          note="próximos 3 meses"
        />
        <Kpi
          label="Em atraso"
          value={overdue}
          format={formatMoney}
          tone={overdue > 0 ? "bad" : undefined}
          note={`${data.kpis.overdue_titles} ${data.kpis.overdue_titles === 1 ? "título vencido" : "títulos vencidos"}`}
          side={overdue > 0 && dre.gross ? <Ring ratio={ratio(overdue, dre.gross)} color="hsl(var(--danger))" /> : null}
        />
        <Kpi
          label="Despesas"
          value={dre.expenses}
          format={formatMoney}
          note={dre.net ? `${formatPercent(ratio(dre.expenses, dre.net) * 100)} da receita líquida` : "no período"}
          side={dre.net ? <Ring ratio={ratio(dre.expenses, dre.net)} color="hsl(var(--warning))" /> : null}
        />
      </KpiRow>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-12">
        <Panel
          title="Do faturamento ao resultado"
          description="Demonstrativo do período, em reais"
          className="xl:col-span-8"
          action={
            dre.gross ? (
              <span
                className={cn(
                  "inline-flex h-[30px] items-center rounded-full px-3 text-[13px]",
                  margin >= 0 ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
                )}
              >
                Margem {formatPercent(margin)}
              </span>
            ) : null
          }
        >
          <Waterfall steps={steps} format={formatMoney} shortFormat={formatThousands} ariaLabel="Demonstrativo do período" />
        </Panel>

        <Panel title="Projeção de 3 meses" description="Mensalidades ativas e saldo de pacotes" className="xl:col-span-4">
          {monthly + packageSlice > 0 ? (
            <>
              <div className="mb-3">
                <Legend items={PROJECTION_SERIES} />
              </div>
              <StackedColumns
                rows={projection}
                series={PROJECTION_SERIES}
                ariaLabel="Receita prevista por mês"
                format={formatMoney}
                axisFormat={(value) => (value >= 1000 ? `${Math.round(value / 1000)}k` : String(Math.round(value)))}
              />
            </>
          ) : (
            <EmptyChart message="Nenhuma mensalidade ou pacote ativo para projetar." />
          )}
        </Panel>

        <Panel
          title="Receita por convênio"
          description={`${formatMoney(revenueTotal)} no período`}
          className="xl:col-span-6"
        >
          <DonutBreakdown
            data={revenue}
            centerLabel={formatThousands(revenueTotal)}
            centerCaption="total"
            format={formatThousands}
            ariaLabel="Receita por convênio"
          />
        </Panel>

        <Panel
          title="Inadimplência por paciente"
          description="Títulos vencidos, do maior atraso para o menor"
          className="xl:col-span-6"
        >
          {debts.length === 0 ? (
            <EmptyChart message="Nenhum título vencido. Tudo em dia." />
          ) : (
            <ul className="grid">
              {debts.map((row, index) => (
                <li
                  key={row.patient}
                  className="grid grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-3 border-b border-border py-2.5 last:border-b-0 motion-safe:animate-[fade-in_0.5s_ease_both]"
                  style={stagger(index, 0.2, 0.05)}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn("grid size-[30px] shrink-0 place-items-center rounded-full text-xs font-semibold", AVATAR_TONES[index % AVATAR_TONES.length])}
                    >
                      {initials(row.patient)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px]">{row.patient}</span>
                      <small className="text-xs text-muted-foreground">
                        {row.titles} {row.titles === 1 ? "título" : "títulos"}
                      </small>
                    </span>
                  </span>
                  <b className="font-mono text-[13px] font-medium">{moneyExactFormat.format(toNumber(row.value))}</b>
                  <span
                    className={cn(
                      "inline-flex h-[26px] items-center justify-center rounded-full text-xs",
                      row.days_overdue > 30 ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning",
                    )}
                  >
                    {row.days_overdue} {row.days_overdue === 1 ? "dia" : "dias"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Lançamentos do período" description={`${data.transactions.count} no total`}>
        {data.transactions.results.length === 0 ? (
          <EmptyChart message="Nenhum lançamento financeiro no período." />
        ) : (
          <TableShell>
            <thead className="bg-secondary text-xs text-muted-foreground">
              <tr>
                <th className="px-4">Data</th>
                <th>Tipo</th>
                <th>Descrição</th>
                <th>Paciente</th>
                <th>Categoria</th>
                <th>Convênio</th>
                <th className="text-right">Valor</th>
                <th>Situação</th>
                <th>Vencimento</th>
                <th className="pr-4">Pagamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.transactions.results.map((row) => (
                <tr key={row.id} className="transition-colors hover:bg-secondary/60">
                  <td className="px-4 font-medium">{dateFormat.format(new Date(`${row.date}T12:00:00`))}</td>
                  <td>{row.type_display}</td>
                  <td className="max-w-56 truncate">{row.description}</td>
                  <td>{row.patient}</td>
                  <td>{row.category_display}</td>
                  <td>{row.insurance}</td>
                  <td className={cn("text-right tabular-nums", row.type === "expense" && "text-danger")}>
                    {moneyExactFormat.format(toNumber(row.amount))}
                  </td>
                  <td>{row.status_display}</td>
                  <td>{row.due_date ? dateFormat.format(new Date(`${row.due_date}T12:00:00`)) : "—"}</td>
                  <td className="pr-4">{row.paid_at ? dateFormat.format(new Date(row.paid_at)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Panel>
    </div>
  );
}
