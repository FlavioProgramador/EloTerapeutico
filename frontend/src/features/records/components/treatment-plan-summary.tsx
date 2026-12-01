"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

interface SummaryUpdate {
  id: number;
  progress: number;
  note: string;
  recorded_on: string;
  created_by: string;
}

interface SummaryGoal {
  id: number;
  title: string;
  description: string;
  category: string;
  priority_display: string;
  status: string;
  status_display: string;
  start_date: string;
  target_date: string | null;
  is_overdue: boolean;
  progress: number;
  initial_progress: number;
  strategies: string;
  evaluation_criteria: string;
  sessions_worked: number;
  last_update: string | null;
  updates: SummaryUpdate[];
}

interface PlanSummary {
  patient_name: string;
  generated_at: string;
  counts: Record<string, number>;
  average_progress: number | null;
  goals: SummaryGoal[];
}

const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const asDate = (value: string) => day.format(new Date(value.length === 10 ? `${value}T12:00:00` : value));

/**
 * Resumo do plano terapêutico para reavaliação e relatórios. Pensado para
 * imprimir ou salvar em PDF pelo navegador: na impressão só o relatório aparece.
 */
export function TreatmentPlanSummary({ patientId }: { patientId: number }) {
  const summary = useQuery({
    queryKey: ["records", "plan-summary", patientId],
    queryFn: async () => (await api.get<PlanSummary>(`records/patients/${patientId}/plan-summary/`)).data,
    enabled: patientId > 0,
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #plan-report, #plan-report * { visibility: visible !important; }
        #plan-report { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 0; box-shadow: none; border: 0; }
        @page { margin: 16mm; }
      }`}</style>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link
          href={`/dashboard/records/${patientId}?tab=plan`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar ao prontuário
        </Link>
        <Button onClick={() => window.print()} leftIcon={<Printer className="h-4 w-4" />} disabled={!summary.data}>
          Imprimir ou salvar PDF
        </Button>
      </div>

      {summary.isLoading ? (
        <div className="h-96 animate-pulse rounded-2xl bg-muted" aria-busy="true" aria-label="Carregando resumo" />
      ) : summary.isError || !summary.data ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
          Não foi possível montar o resumo do plano.{" "}
          <button type="button" className="font-medium underline" onClick={() => summary.refetch()}>
            Tentar de novo
          </button>
        </p>
      ) : (
        <Report data={summary.data} />
      )}
    </div>
  );
}

function Report({ data }: { data: PlanSummary }) {
  const active = (data.counts.active ?? 0) + (data.counts.paused ?? 0);
  return (
    <article
      id="plan-report"
      className="rounded-2xl border border-neutral-200 bg-white p-8 text-[13px] leading-relaxed text-neutral-900 shadow-sm"
    >
      <header className="border-b border-neutral-200 pb-4">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-500">Plano terapêutico · resumo</p>
        <h1 className="mt-1 text-xl font-semibold !text-neutral-900">{data.patient_name}</h1>
        <p className="mt-1 text-neutral-500">Gerado em {asDate(data.generated_at)}. Documento clínico confidencial.</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Metas em andamento" value={String(active)} />
          <Stat label="Concluídas" value={String(data.counts.completed ?? 0)} />
          <Stat label="Progresso médio" value={data.average_progress === null ? "—" : `${data.average_progress}%`} />
          <Stat label="Total de metas" value={String(data.goals.length)} />
        </dl>
      </header>

      {data.goals.length === 0 ? (
        <p className="mt-6 text-neutral-500">Nenhuma meta cadastrada neste plano.</p>
      ) : (
        <ol className="mt-6 grid gap-6">
          {data.goals.map((goal, index) => (
            <li key={goal.id} className="break-inside-avoid">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[15px] font-semibold !text-neutral-900">
                  {index + 1}. {goal.title}
                </h2>
                <span className="text-neutral-500">
                  {goal.status_display} · prioridade {goal.priority_display.toLowerCase()}
                  {goal.is_overdue ? " · prazo vencido" : ""}
                </span>
              </div>
              {goal.description ? <p className="mt-1 text-neutral-700">{goal.description}</p> : null}
              <p className="mt-1 text-neutral-500">
                Início {asDate(goal.start_date)}
                {goal.target_date ? ` · prazo ${asDate(goal.target_date)}` : ""} · {goal.sessions_worked} sessão(ões)
                trabalhada(s)
              </p>

              <div className="mt-3 flex items-center gap-4">
                <Sparkline updates={goal.updates} current={goal.progress} />
                <p className="text-neutral-800">
                  Progresso: <strong>{goal.initial_progress}%</strong> → <strong>{goal.progress}%</strong>
                  {goal.last_update ? <span className="text-neutral-500"> (último registro {asDate(goal.last_update)})</span> : null}
                </p>
              </div>

              {goal.strategies ? (
                <p className="mt-2 text-neutral-800">
                  <span className="font-semibold">Estratégias: </span>
                  {goal.strategies}
                </p>
              ) : null}
              {goal.evaluation_criteria ? (
                <p className="mt-1 text-neutral-800">
                  <span className="font-semibold">Critérios de avaliação: </span>
                  {goal.evaluation_criteria}
                </p>
              ) : null}

              {goal.updates.length ? (
                <table className="mt-3 w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-neutral-200 text-left text-neutral-500">
                      <th className="py-1 pr-3 font-medium">Data</th>
                      <th className="py-1 pr-3 font-medium">Progresso</th>
                      <th className="py-1 font-medium">Registro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {goal.updates.map((update) => (
                      <tr key={update.id} className="border-b border-neutral-100 align-top">
                        <td className="py-1 pr-3 whitespace-nowrap">{asDate(update.recorded_on)}</td>
                        <td className="py-1 pr-3 tabular-nums">{update.progress}%</td>
                        <td className="py-1 text-neutral-700">{update.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mt-2 text-neutral-500">Sem acompanhamentos registrados.</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-neutral-200 px-3 py-2">
      <dt className="text-[11px] text-neutral-500">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Sparkline({ updates, current }: { updates: SummaryUpdate[]; current: number }) {
  const values = updates.length ? updates.map((update) => update.progress) : [current];
  const width = 120;
  const height = 32;
  const x = (index: number) => (values.length === 1 ? width / 2 : (index / (values.length - 1)) * width);
  const y = (value: number) => height - 2 - (value / 100) * (height - 4);
  const path = values.map((value, index) => `${index ? "L" : "M"}${x(index)},${y(value)}`).join(" ");
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Progresso ao longo do tempo: ${values.join("%, ")}%`}
      className="shrink-0"
    >
      <line x1={0} x2={width} y1={y(100)} y2={y(100)} stroke="#e5e5e5" strokeDasharray="2 2" />
      <path d={path} fill="none" stroke="#c2410c" strokeWidth={2} strokeLinejoin="round" />
      {values.map((value, index) => (
        <circle key={index} cx={x(index)} cy={y(value)} r={2.5} fill="#c2410c" />
      ))}
    </svg>
  );
}
