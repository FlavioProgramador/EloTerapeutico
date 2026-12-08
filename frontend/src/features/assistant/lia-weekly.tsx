"use client";

import { useQuery } from "@tanstack/react-query";
import { RotateCw, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

import { type AssistantWeekly, getAssistantWeekly } from "./api";

export const WEEKLY_PROMPT =
  "Como foi minha última semana? Resuma os números e aponte o que merece atenção na semana atual.";

function Change({ value, what }: { value: number | null; what: string }) {
  if (value === null) return null;
  const text =
    value === 0
      ? "igual à anterior"
      : `${value > 0 ? "+" : ""}${value}% vs. anterior`;
  return (
    <span
      className={cn(
        "text-[11px]",
        value > 0
          ? "text-success"
          : value < 0
            ? "text-danger"
            : "text-muted-foreground",
      )}
      aria-label={`${what}: ${value === 0 ? "igual à semana anterior" : `${value > 0 ? "aumento" : "queda"} de ${Math.abs(value)}% sobre a semana anterior`}`}
    >
      {text}
    </span>
  );
}

function Stat({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card/70 px-3 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-[15px] text-foreground">{value}</span>
        {children}
      </dd>
    </div>
  );
}

function stats(data: AssistantWeekly) {
  const items: React.ReactNode[] = [];
  const { sessions, finances, patients, forms } = data;
  if (sessions) {
    items.push(
      <Stat
        key="done"
        label="Sessões realizadas"
        value={String(sessions.completed)}
      >
        <Change value={sessions.completed_change} what="Sessões realizadas" />
      </Stat>,
      <Stat
        key="rate"
        label="Comparecimento"
        value={
          sessions.attendance_rate === null
            ? "—"
            : `${sessions.attendance_rate}%`
        }
      >
        <span className="text-[11px] text-muted-foreground">
          {sessions.missed} {sessions.missed === 1 ? "falta" : "faltas"} ·{" "}
          {sessions.cancelled}{" "}
          {sessions.cancelled === 1 ? "cancelada" : "canceladas"}
        </span>
      </Stat>,
    );
  }
  if (finances) {
    items.push(
      <Stat key="money" label="Recebido" value={finances.received}>
        <Change value={finances.received_change} what="Recebido" />
      </Stat>,
    );
  }
  if (patients)
    items.push(
      <Stat key="new" label="Pacientes novos" value={String(patients.new)} />,
    );
  if (forms)
    items.push(
      <Stat
        key="forms"
        label="Formulários respondidos"
        value={String(forms.submitted)}
      />,
    );
  return items;
}

/** Números da última semana completa, calculados no servidor e sem IA. */
export function LiaWeekly({ onAsk }: { onAsk: (prompt: string) => void }) {
  const weekly = useQuery({
    queryKey: ["assistant", "weekly"],
    queryFn: getAssistantWeekly,
    staleTime: 5 * 60_000,
  });

  if (weekly.isLoading) {
    return (
      <div
        className="mt-3 h-20 animate-pulse rounded-xl bg-secondary/70"
        aria-label="Carregando o resumo da semana"
      />
    );
  }
  if (weekly.isError || !weekly.data) {
    return (
      <p
        className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-danger"
        role="alert"
      >
        Não foi possível montar o resumo da semana.
        <button
          type="button"
          onClick={() => weekly.refetch()}
          className="inline-flex items-center gap-1 underline"
        >
          <RotateCw className="h-3 w-3" aria-hidden="true" /> Tentar de novo
        </button>
      </p>
    );
  }

  const data = weekly.data;
  const items = stats(data);
  const quiet =
    data.sessions &&
    data.sessions.completed + data.sessions.missed + data.sessions.cancelled ===
      0;

  return (
    <div className="mt-2">
      <p className="text-[14px]">
        Semana de {data.week.label}
        {quiet ? ": nenhuma sessão registrada." : "."}
      </p>
      {items.length > 0 ? (
        <dl className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {items}
        </dl>
      ) : (
        <p className="mt-2 text-[13px] text-muted-foreground">
          Seu acesso não inclui os números desta semana.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-foreground/[0.07] pt-3 text-[13px]">
        <span className="text-muted-foreground">
          {data.current
            ? `Esta semana: ${data.current.scheduled} ${data.current.scheduled === 1 ? "sessão marcada" : "sessões marcadas"} daqui em diante` +
              (data.current.unconfirmed
                ? `, ${data.current.unconfirmed} sem confirmação.`
                : ".")
            : null}
        </span>
        <button
          type="button"
          onClick={() => onAsk(WEEKLY_PROMPT)}
          className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft/60 px-2.5 py-0.5 text-xs text-foreground transition hover:bg-primary-soft"
        >
          <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
          Pedir análise à Lia
        </button>
      </div>
    </div>
  );
}
