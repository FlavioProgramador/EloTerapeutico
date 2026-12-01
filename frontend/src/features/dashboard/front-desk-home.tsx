"use client";

import Link from "next/link";
import { useId, useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  MessageSquare,
  RefreshCw,
  UserPlus,
  Users,
  CalendarDays,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth";
import { useTodayAppointments } from "@/features/agenda/hooks/use-agenda";
import type { AgendaAppointment } from "@/features/agenda/types";
import { cn } from "@/lib/utils";

import { ActivityFeed } from "./components/activity-feed";
import { MonthProgress } from "./components/month-progress";
import { PatientRequests } from "./components/patient-requests";
import { Card, CardHeader, HIDDEN_MONEY, Pill } from "./components/primitives";
import { TodayPanel } from "./components/today-panel";
import { greeting, longDate, sentenceCase, shortTime } from "./overview/format";
import type { DashboardOverview } from "./overview/types";
import { useDashboardOverview } from "./overview/use-overview";

const CLOSED = new Set(["cancelled", "completed", "missed", "rescheduled"]);

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

/**
 * Visão geral da recepção: o dia de hoje, quem chega a seguir e o que falta
 * confirmar. Sem indicadores clínicos nem financeiros, que este papel não acessa.
 */
export function FrontDeskHome() {
  const { user } = useAuth();
  const reduce = useReducedMotion();
  const now = useMemo(() => new Date(), []);
  const overview = useDashboardOverview(30);
  const today = useTodayAppointments();

  const rise = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 14 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.6, delay, ease: [0.2, 0.8, 0.2, 1] as const },
        };

  if (overview.isLoading || today.isLoading) {
    return (
      <div aria-busy="true" aria-label="Carregando o dia" className="mx-auto grid max-w-[1360px] gap-5">
        <div className="h-24 w-full max-w-xl animate-pulse rounded-2xl bg-muted" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-[112px] animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
        <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="h-[380px] animate-pulse rounded-2xl bg-muted" />
          <div className="h-[380px] animate-pulse rounded-2xl bg-muted" />
        </div>
      </div>
    );
  }

  const data = overview.data;
  if (overview.isError || !data || !data.agenda) {
    return (
      <div className="grid min-h-[28rem] place-items-center rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <div>
          <AlertTriangle aria-hidden="true" className="mx-auto h-8 w-8 text-warning" />
          <h1 className="mt-4 text-lg font-semibold">Não foi possível carregar o dia</h1>
          <p className="mt-2 text-sm text-muted-foreground">Verifique sua conexão e tente novamente.</p>
          <Button
            className="mt-5"
            onClick={() => {
              void overview.refetch();
              void today.refetch();
            }}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Tentar de novo
          </Button>
        </div>
      </div>
    );
  }

  const agenda = data.agenda;
  const appointments = [...(today.data ?? [])].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const open = appointments.filter((item) => !CLOSED.has(item.status));
  const next = open.find((item) => new Date(item.end_time) >= now) ?? null;
  // Quem já respondeu pedindo remarcação ou avisando que não vai está em "Pedidos".
  const unconfirmedToday = open.filter((item) => item.status === "scheduled" && !item.patient_response).length;
  const requests = agenda.patient_requests ?? { count: 0, items: [] };
  const name = user?.full_name?.split(" ")[0];

  return (
    <div className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)] gap-5 pb-10">
      <motion.header {...rise(0)} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <p className="text-[13px] text-muted-foreground">{sentenceCase(longDate.format(now))}</p>
          <h1 className="mb-2.5 mt-1.5 text-[clamp(30px,3.4vw,44px)] font-medium leading-[1.04] tracking-[-0.035em] [text-wrap:balance]">
            {greeting(now)}
            {name ? (
              <>
                , <span className="font-serif text-[1.08em] italic tracking-[-0.01em]">{name}.</span>
              </>
            ) : (
              "."
            )}
          </h1>
          <DayStory
            open={open.length}
            next={next}
            unconfirmedTomorrow={agenda.tomorrow_unconfirmed.count}
            requests={requests.count}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
          <Link
            href="/dashboard/patients?novo=1"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium transition hover:bg-secondary"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" /> Novo paciente
          </Link>
          <Link
            href="/dashboard/agenda?nova=1"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-foreground px-4 text-sm font-medium text-background transition hover:opacity-90"
          >
            <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Marcar sessão
          </Link>
        </div>
      </motion.header>

      <section aria-label="Resumo do dia" className="grid grid-cols-2 gap-3 sm:gap-3.5 xl:grid-cols-4">
        <motion.div {...rise(0.05)} className="min-w-0">
          <Stat
            icon={CalendarCheck2}
            label="Sessões hoje"
            value={String(open.length)}
            note={
              agenda.today.online
                ? `${agenda.today.online} por vídeo`
                : appointments.length > open.length
                  ? plural(appointments.length - open.length, "encerrada ou cancelada", "encerradas ou canceladas")
                  : "todas presenciais"
            }
          />
        </motion.div>
        <motion.div {...rise(0.1)} className="min-w-0">
          <Stat
            icon={Clock3}
            label="Próxima"
            value={next ? shortTime.format(new Date(next.start_time)) : "—"}
            note={next ? `${firstName(next.patient_name)} · ${next.modality === "online" ? "vídeo" : "presencial"}` : "Nada mais hoje"}
            tone={next ? "brand" : "neutral"}
          />
        </motion.div>
        <motion.div {...rise(0.15)} className="min-w-0">
          <Stat
            icon={CalendarClock}
            label="Confirmar"
            value={String(agenda.tomorrow_unconfirmed.count + unconfirmedToday)}
            note={
              agenda.tomorrow_unconfirmed.count + unconfirmedToday
                ? `${unconfirmedToday} hoje · ${agenda.tomorrow_unconfirmed.count} amanhã`
                : "Tudo confirmado"
            }
            tone={agenda.tomorrow_unconfirmed.count + unconfirmedToday ? "warn" : "good"}
          />
        </motion.div>
        <motion.div {...rise(0.2)} className="min-w-0">
          <Stat
            icon={Users}
            label="No mês"
            value={String(agenda.month.marked)}
            note={`${agenda.month.marked === 1 ? "sessão marcada" : "sessões marcadas"} · ${plural(agenda.month.done, "realizada", "realizadas")}`}
          />
        </motion.div>
      </section>

      <div className="grid items-stretch gap-3.5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <motion.div className="flex min-w-0 [&>*]:flex-1" {...rise(0.25)}>
          <TodayPanel items={appointments} canOpenRecords={false} />
        </motion.div>
        <div className="grid min-w-0 content-start gap-3.5">
          {requests.count > 0 && (
            <motion.div {...rise(0.28)}>
              <PatientRequests count={requests.count} items={requests.items} />
            </motion.div>
          )}
          <motion.div {...rise(0.3)}>
            <ConfirmTomorrow items={agenda.tomorrow_unconfirmed.items} count={agenda.tomorrow_unconfirmed.count} />
          </motion.div>
          <motion.div {...rise(0.35)}>
            <Shortcuts />
          </motion.div>
        </div>
      </div>

      <div className="grid items-start gap-3.5 xl:grid-cols-[380px_minmax(0,1fr)]">
        <motion.div className="grid min-w-0" {...rise(0.4)}>
          <MonthProgress marked={agenda.month.marked} done={agenda.month.done} />
        </motion.div>
        <motion.div className="min-w-0" {...rise(0.45)}>
          {/* A recepção não vê valores: o feed só traz agenda e formulários. */}
          <ActivityFeed items={data.activity} formatMoney={() => HIDDEN_MONEY} />
        </motion.div>
      </div>
    </div>
  );
}

function DayStory({
  open,
  next,
  unconfirmedTomorrow,
  requests,
}: {
  open: number;
  next: AgendaAppointment | null;
  unconfirmedTomorrow: number;
  requests: number;
}) {
  return (
    <p className="max-w-[64ch] text-[15px] text-muted-foreground [text-wrap:pretty]">
      {open ? (
        <>
          Hoje há <b className="font-medium text-foreground tabular-nums">{open}</b> {open === 1 ? "sessão" : "sessões"} na agenda
          {next ? (
            <>
              ; a próxima é às <b className="font-medium text-foreground">{shortTime.format(new Date(next.start_time))}</b>.
            </>
          ) : (
            ", e todas já passaram."
          )}
        </>
      ) : (
        "A agenda de hoje está livre."
      )}{" "}
      {unconfirmedTomorrow > 0 ? (
        <span className="font-medium text-warning">
          {unconfirmedTomorrow} {unconfirmedTomorrow === 1 ? "sessão de amanhã ainda precisa" : "sessões de amanhã ainda precisam"} de confirmação.
        </span>
      ) : (
        "Amanhã está tudo confirmado."
      )}
      {requests > 0 && (
        <>
          {" "}
          <span className="font-medium text-warning">
            {requests} {requests === 1 ? "paciente pediu" : "pacientes pediram"} retorno.
          </span>
        </>
      )}
    </p>
  );
}

const STAT_TONE = {
  neutral: "bg-secondary text-muted-foreground",
  brand: "bg-primary-soft text-primary",
  warn: "bg-warning-soft text-warning",
  good: "bg-success-soft text-success",
} as const;

function Stat({
  icon: Icon,
  label,
  value,
  note,
  tone = "neutral",
}: {
  icon: typeof Clock3;
  label: string;
  value: string;
  note: string;
  tone?: keyof typeof STAT_TONE;
}) {
  return (
    <Card className="flex h-full flex-col gap-2 p-[18px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <span className={cn("grid size-7 place-items-center rounded-lg", STAT_TONE[tone])}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
      <span className="text-[30px] font-medium leading-none tracking-[-0.04em] tabular-nums">{value}</span>
      <span className="truncate text-xs text-muted-foreground">{note}</span>
    </Card>
  );
}

function ConfirmTomorrow({
  items,
  count,
}: {
  items: NonNullable<DashboardOverview["agenda"]>["tomorrow_unconfirmed"]["items"];
  count: number;
}) {
  const titleId = useId();
  return (
    <Card aria-labelledby={titleId} className="pb-3">
      <CardHeader
        titleId={titleId}
        title="Confirmar amanhã"
        description={count ? "Sessões ainda sem confirmação do paciente" : "Nenhuma pendência para amanhã"}
        action={count ? <Pill tone="warn">{count}</Pill> : undefined}
      />
      {count ? (
        <ul className="mt-2.5 grid px-2">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`/dashboard/agenda?appointment=${item.id}`}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition hover:bg-secondary"
              >
                <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">
                  {shortTime.format(new Date(item.start_time))}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{item.patient}</span>
                <span className="text-xs text-primary">Abrir</span>
              </Link>
            </li>
          ))}
          {count > items.length && (
            <li className="px-3 pt-1 text-xs text-muted-foreground">
              e mais {count - items.length}.{" "}
              <Link href="/dashboard/agenda" className="font-medium text-primary hover:underline">
                Ver na agenda
              </Link>
            </li>
          )}
        </ul>
      ) : (
        <div className="mx-5 mt-3 flex items-center gap-2.5 text-[13px] text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" /> Tudo certo por aqui.
        </div>
      )}
    </Card>
  );
}

const SHORTCUTS = [
  { href: "/dashboard/agenda?nova=1", label: "Marcar sessão", note: "Encaixe ou retorno", icon: CalendarPlus },
  { href: "/dashboard/patients?novo=1", label: "Cadastrar paciente", note: "Ficha e contato", icon: UserPlus },
  { href: "/dashboard/agenda", label: "Ver a semana", note: "Horários livres", icon: CalendarDays },
  { href: "/dashboard/comunicacoes", label: "Mensagens", note: "Lembretes e avisos", icon: MessageSquare },
] as const;

function Shortcuts() {
  const titleId = useId();
  return (
    <Card aria-labelledby={titleId} className="pb-4">
      <CardHeader titleId={titleId} title="Atalhos" />
      <div className="mt-3 grid grid-cols-2 gap-2 px-4">
        {SHORTCUTS.map(({ href, label, note, icon: Icon }) => (
          <Link
            key={label}
            href={href}
            className="group grid gap-1 rounded-xl border border-border bg-background/40 p-3 transition hover:border-primary/40 hover:bg-secondary"
          >
            <Icon className="h-4 w-4 text-muted-foreground transition group-hover:text-primary" aria-hidden="true" />
            <span className="text-[13px] font-medium">{label}</span>
            <span className="text-[11.5px] text-muted-foreground">{note}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}
