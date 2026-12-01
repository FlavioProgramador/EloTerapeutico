"use client";

import { ChevronLeft, FileDown, FileSpreadsheet, Mail, Phone, Plus, User } from "lucide-react";

import { Badge, getPatientStatusVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RecordSummary } from "../types";

interface RecordHeaderProps {
  summary: RecordSummary;
  exporting: boolean;
  onBack: () => void;
  onNewEvolution: () => void;
  onFillForm: () => void;
  onExport: () => void;
}

/** Cabeçalho do prontuário: quem é o paciente e as ações principais, sem ruído visual. */
export function RecordHeader({
  summary,
  exporting,
  onBack,
  onNewEvolution,
  onFillForm,
  onExport,
}: RecordHeaderProps) {
  const patient = summary.patient;
  const initials = patient.full_name
    .split(" ")
    .filter((part) => part.length > 1)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  const start = new Date(summary.treatment_start);
  const months = Math.max(
    0,
    (new Date().getFullYear() - start.getFullYear()) * 12 + new Date().getMonth() - start.getMonth(),
  );
  const next = summary.next_session;
  const nextDate = next ? new Date(next.start_time) : null;
  const stats: Array<{ label: string; value: string; note: React.ReactNode }> = [
    {
      label: "Em acompanhamento",
      value: months < 1 ? "Este mês" : months === 1 ? "1 mês" : `${months} meses`,
      note: `desde ${start.toLocaleDateString("pt-BR")}`,
    },
    {
      // `sessions_total` conta evoluções registradas (não sessões da agenda).
      label: "Evoluções registradas",
      value: String(summary.sessions_total),
      note: summary.sessions_total ? "no prontuário" : "nenhuma ainda",
    },
    {
      label: "Última sessão",
      value: summary.last_session ? shortDate.format(new Date(summary.last_session)) : "—",
      note: summary.last_session ? sinceLabel(summary.last_session) : "nenhuma sessão realizada",
    },
    {
      label: "Próxima sessão",
      value: nextDate ? `${weekdayDate.format(nextDate).replace(".", "")} · ${time.format(nextDate)}` : "—",
      note: next ? (
        <span
          className={
            next.status === "confirmed"
              ? "inline-flex rounded-full bg-primary-soft px-2 py-0.5 text-xs text-primary"
              : "inline-flex rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning"
          }
        >
          {next.status === "confirmed" ? "Confirmada" : "Sem confirmação"}
        </span>
      ) : (
        "nenhuma marcada"
      ),
    },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-4 bg-[radial-gradient(120%_140%_at_0%_0%,hsl(var(--brand)/0.09),transparent_55%)] px-5 py-5">
      <div className="flex min-w-0 items-center gap-3.5">
        <div
          aria-hidden="true"
          className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary-soft text-lg font-semibold text-primary"
        >
          {initials}
        </div>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2.5 text-[26px] font-medium leading-tight tracking-[-0.03em]">
            <span className="min-w-0 break-words">{patient.full_name}</span>
            <Badge variant={getPatientStatusVariant(patient.status)}>{patient.status_display}</Badge>
          </h1>
          <div className="mt-1 flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <User aria-hidden="true" className="h-3.5 w-3.5" />
              {patient.age ? `${patient.age} anos` : "Idade não informada"}
            </span>
            {patient.phone && (
              <span className="inline-flex items-center gap-1.5">
                <Phone aria-hidden="true" className="h-3.5 w-3.5" />
                {patient.phone}
              </span>
            )}
            {patient.email && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Mail aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="truncate">{patient.email}</span>
              </span>
            )}

          </div>
        </div>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack} leftIcon={<ChevronLeft className="h-4 w-4" />} title="Voltar para Pacientes">
          Voltar
        </Button>
        <Button variant="outline" isLoading={exporting} onClick={onExport} leftIcon={<FileDown className="h-4 w-4" />}>
          Gerar PDF
        </Button>
        <Button variant="outline" onClick={onFillForm} leftIcon={<FileSpreadsheet className="h-4 w-4" />}>
          Aplicar formulário
        </Button>
        <Button onClick={onNewEvolution} leftIcon={<Plus className="h-4 w-4" />}>
          Nova evolução
        </Button>
      </div>
    </div>
      <dl className="grid grid-cols-2 border-t border-border xl:grid-cols-4">
        {stats.map((stat, index) => (
          <div
            key={stat.label}
            className={
              "grid min-w-0 gap-0.5 px-5 py-3.5 " +
              (index % 2 === 1 ? "border-l border-border " : "") +
              (index >= 2 ? "border-t border-border xl:border-t-0 " : "") +
              (index === 2 ? "xl:border-l" : "")
            }
          >
            <dt className="text-[12.5px] text-muted-foreground">{stat.label}</dt>
            <dd className="truncate text-xl font-medium tracking-[-0.02em]">{stat.value}</dd>
            <dd className="text-xs text-muted-foreground">{stat.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const weekdayDate = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function sinceLabel(value: string) {
  const days = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 86_400_000));
  if (days === 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 30) return `há ${days} dias`;
  const months = Math.round(days / 30);
  return months <= 1 ? "há 1 mês" : `há ${months} meses`;
}
