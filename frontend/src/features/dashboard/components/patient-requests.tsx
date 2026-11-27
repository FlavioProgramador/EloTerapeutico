"use client";

import Link from "next/link";
import { useId } from "react";

import type { PatientRequest } from "../overview/types";
import { Card, CardHeader, Pill } from "./primitives";

const when = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const LABEL: Record<PatientRequest["response"], { text: string; tone: "warn" | "bad" }> = {
  reschedule_requested: { text: "Remarcar", tone: "warn" },
  cancel_requested: { text: "Não vai", tone: "bad" },
};

/** Respostas dos pacientes que pedem ação da equipe: remarcar ou liberar o horário. */
export function PatientRequests({ count, items }: { count: number; items: PatientRequest[] }) {
  const titleId = useId();
  if (!count) return null;
  return (
    <Card aria-labelledby={titleId} className="border-warning/35 pb-3">
      <CardHeader
        titleId={titleId}
        title="Pedidos dos pacientes"
        description="Responderam ao lembrete"
        action={<Pill tone="warn">{count}</Pill>}
      />
      <ul className="mt-2.5 grid px-2">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={`/dashboard/agenda?appointment=${item.id}`}
              className="grid gap-0.5 rounded-xl px-3 py-2.5 text-sm transition hover:bg-secondary"
            >
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{item.patient}</span>
                <Pill tone={LABEL[item.response].tone}>{LABEL[item.response].text}</Pill>
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {when.format(new Date(item.start_time)).replace(".", "")}
              </span>
              {item.note ? (
                <span className="truncate text-xs text-muted-foreground" title={item.note}>
                  “{item.note}”
                </span>
              ) : null}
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
    </Card>
  );
}
