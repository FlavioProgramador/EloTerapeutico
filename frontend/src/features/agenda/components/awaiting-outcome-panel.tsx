"use client";

import { useState } from "react";
import { ChevronDown, ClipboardCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useOrganization } from "@/contexts/organization";
import { can } from "@/features/organizations/capabilities";
import { cn } from "@/lib/utils";

import { useAppointmentTransition, useAwaitingOutcome } from "../hooks/use-agenda";
import type { AgendaAppointment } from "../types";

const PREVIEW_SIZE = 5;

function whenLabel(item: AgendaAppointment) {
  const start = new Date(item.start_time);
  const day = start
    .toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })
    .replace(".", "");
  const hour = start.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${day} · ${hour}`;
}

/**
 * Sessões que já terminaram e seguem "agendada" ou "confirmada": um clique marca realizada ou falta.
 * Some quando não há nada pendente; o backend limita ao profissional quando o cargo pede.
 */
export function AwaitingOutcomePanel() {
  const { activeMembership } = useOrganization();
  const allowed = can(activeMembership, "scheduling.manage");
  const query = useAwaitingOutcome(allowed);
  const transition = useAppointmentTransition();
  const [open, setOpen] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState<{ id: number; action: string } | null>(null);

  if (!allowed || query.isLoading) return null;
  if (query.isError) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-[18px] py-3 text-sm text-muted-foreground">
        Não deu para ver as sessões que ficaram sem desfecho.
        <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
          Tentar de novo
        </Button>
      </p>
    );
  }
  const data = query.data;
  if (!data || data.count === 0) return null;

  const many = new Set(data.results.map((item) => item.therapist)).size > 1;
  const visible = showAll ? data.results : data.results.slice(0, PREVIEW_SIZE);
  const hidden = data.results.length - visible.length;
  const title =
    data.count === 1
      ? "1 sessão passou sem desfecho"
      : `${data.count} sessões passaram sem desfecho`;

  function mark(item: AgendaAppointment, action: "complete" | "mark-no-show") {
    setPending({ id: item.id, action });
    transition.mutate(
      { id: item.id, action },
      { onSettled: () => setPending(null) },
    );
  }

  return (
    <section
      aria-labelledby="awaiting-outcome-title"
      className="rounded-2xl border border-warning/25 bg-warning-soft/50 px-[18px] py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-card text-warning">
            <ClipboardCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 id="awaiting-outcome-title" className="text-[15px] font-medium tracking-[-0.01em]">
              {title}
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Marque se aconteceu ou se o paciente faltou. Assim o prontuário e o financeiro ficam em dia.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={open}
          aria-controls="awaiting-outcome-list"
          onClick={() => setOpen((value) => !value)}
          rightIcon={<ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />}
        >
          {open ? "Recolher" : "Ver sessões"}
        </Button>
      </div>

      {open && (
        <>
          <ul id="awaiting-outcome-list" className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {visible.map((item) => {
              const busy = pending?.id === item.id;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <span className="w-[8.5rem] shrink-0 font-mono text-xs text-muted-foreground">
                    {whenLabel(item)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm font-medium text-foreground">
                      {item.patient_name}
                    </strong>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[many ? item.therapist_name : null, item.modality_display, item.status_display]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Marcar falta de ${item.patient_name} em ${whenLabel(item)}`}
                      isLoading={busy && pending?.action === "mark-no-show"}
                      disabled={busy || transition.isPending}
                      onClick={() => mark(item, "mark-no-show")}
                    >
                      Faltou
                    </Button>
                    <Button
                      size="sm"
                      aria-label={`Marcar como realizada a sessão de ${item.patient_name} em ${whenLabel(item)}`}
                      isLoading={busy && pending?.action === "complete"}
                      disabled={busy || transition.isPending}
                      onClick={() => mark(item, "complete")}
                    >
                      Realizada
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {data.count > data.results.length
                ? `Aparecem as ${data.results.length} mais antigas. `
                : ""}
              Entram aqui as sessões dos últimos 30 dias.
            </p>
            {hidden > 0 || showAll ? (
              <Button size="sm" variant="ghost" onClick={() => setShowAll((value) => !value)}>
                {showAll ? "Mostrar menos" : `Ver mais ${hidden}`}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
