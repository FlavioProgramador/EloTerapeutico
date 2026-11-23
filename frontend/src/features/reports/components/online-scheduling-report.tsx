"use client";

import { AlertTriangle, CalendarClock, Eye, MousePointerClick, UserCheck } from "lucide-react";

import type { OnlineSchedulingReport } from "../types";
import { Funnel, Gauge, SegmentBreakdown } from "./report-charts";
import { formatInt, formatPercent, Kpi, KpiRow, Panel, Ring } from "./report-kit";

function formatMinutes(value: number) {
  const minutes = Math.round(value);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
}

const STEPS_PREVIEW = [
  { icon: Eye, label: "Visualizações", caption: "acessos à sua página" },
  { icon: MousePointerClick, label: "Solicitações", caption: "pedidos de horário" },
  { icon: UserCheck, label: "Aprovadas", caption: "viraram sessão" },
];

/** Enquanto o recurso não está ativo, mostramos o que vai aparecer aqui, sem números inventados. */
function NotEnabled() {
  return (
    <Panel title="Agendamento online" description="Ainda não está ativo neste consultório">
      <div className="grid gap-6 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:items-center">
        <div className="grid gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-primary-soft text-primary">
            <CalendarClock aria-hidden="true" className="h-5 w-5" />
          </span>
          <h3 className="text-lg font-medium tracking-[-0.02em]">Quando estiver ativo, este relatório mostra o caminho do paciente</h3>
          <p className="max-w-[52ch] text-[13.5px] text-muted-foreground">
            Quantas pessoas visitam sua página, quantas pedem horário e quantas viram sessão marcada, além do tempo que
            você leva para responder.
          </p>
        </div>
        <ol aria-label="Etapas acompanhadas" className="grid gap-2.5">
          {STEPS_PREVIEW.map((step, index) => (
            <li key={step.label} className="grid grid-cols-[132px_minmax(0,1fr)] items-center gap-3">
              <span className="min-w-0">
                <b className="flex items-center gap-1.5 text-sm font-medium">
                  <step.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {step.label}
                </b>
                <small className="block truncate text-xs text-muted-foreground">{step.caption}</small>
              </span>
              <span
                aria-hidden="true"
                className="h-11 rounded-xl border border-dashed border-border-strong bg-secondary/60"
                style={{ width: `${100 - index * 26}%` }}
              />
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}

export function OnlineSchedulingReportView({ data }: { data: OnlineSchedulingReport }) {
  if (!data.enabled) return <NotEnabled />;
  const { kpis, statuses } = data;
  const answered = statuses.approved.count + statuses.pending.count + statuses.rejected.count;
  const approvedRatio = answered ? statuses.approved.count / answered : 0;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {kpis.pending_requests > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-warning-soft px-4 py-3 text-[13.5px] text-warning">
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>
            <b className="font-medium">
              {kpis.pending_requests} {kpis.pending_requests === 1 ? "solicitação" : "solicitações"}
            </b>{" "}
            esperando sua resposta.
          </span>
        </div>
      )}
      <KpiRow>
        <Kpi label="Visualizações" value={kpis.views} format={formatInt} note={`${formatInt(kpis.unique_views)} visitantes únicos`} />
        <Kpi label="Solicitações" value={kpis.requests} format={formatInt} note={`${formatInt(kpis.pending_requests)} aguardando`} />
        <Kpi
          label="Conversão"
          value={kpis.conversion_rate}
          format={formatPercent}
          note="visitas que viraram pedido"
          side={<Ring ratio={kpis.conversion_rate / 100} color="hsl(var(--success))" />}
        />
        <Kpi
          label="Tempo de resposta"
          value={kpis.average_approval_minutes}
          format={formatMinutes}
          note="média até aprovar"
        />
      </KpiRow>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-12">
        <Panel title="Do acesso à sessão marcada" description="Quantas pessoas avançam em cada etapa" className="xl:col-span-8">
          <Funnel
            format={formatInt}
            steps={[
              { label: "Visualizações", caption: "acessos à página", value: kpis.views, className: "bg-brand/40" },
              { label: "Visitantes", caption: "pessoas diferentes", value: kpis.unique_views, className: "bg-brand/60" },
              { label: "Solicitações", caption: "pedidos de horário", value: kpis.requests, className: "bg-brand/80", dark: true },
              { label: "Aprovadas", caption: "viraram sessão", value: statuses.approved.count, className: "bg-brand", dark: true },
            ]}
          />
        </Panel>

        <Panel
          title="Respostas às solicitações"
          description={`${formatInt(answered)} ${answered === 1 ? "pedido" : "pedidos"} no período`}
          className="xl:col-span-4"
        >
          {answered > 0 && (
            <div className="mb-4">
              <Gauge ratio={approvedRatio} label={formatPercent(approvedRatio * 100)} caption="aprovadas" />
            </div>
          )}
          <SegmentBreakdown
            ariaLabel="Solicitações por situação"
            format={formatInt}
            data={[
              { label: "Aprovadas", value: statuses.approved.count, className: "bg-success" },
              { label: "Aguardando", value: statuses.pending.count, className: "bg-warning" },
              { label: "Recusadas", value: statuses.rejected.count, className: "bg-danger" },
            ]}
          />
        </Panel>
      </div>
    </div>
  );
}
