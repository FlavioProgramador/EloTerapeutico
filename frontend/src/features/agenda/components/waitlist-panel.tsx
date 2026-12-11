"use client";

import { useState } from "react";
import { Hourglass, Pencil, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";

import { describePreferences, useRemoveWaitlistEntry, useWaitlist, type WaitlistEntry } from "../hooks/use-waitlist";
import { WaitlistEntryModal } from "./waitlist-entry-modal";

const since = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });
const short = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const OFFER_TONE: Record<string, string> = {
  pending: "bg-primary-soft text-primary",
  declined: "bg-secondary text-muted-foreground",
  taken: "bg-warning-soft text-warning",
  cancelled: "bg-secondary text-muted-foreground",
  accepted: "bg-success-soft text-success",
};

function waitingFor(createdAt: string) {
  const days = Math.round((new Date(createdAt).getTime() - Date.now()) / 86_400_000);
  return days === 0 ? "Entrou hoje" : `Entrou ${since.format(days, "day")}`;
}

/** Quem quer horário. O encaixe em si sai da agenda, quando um horário vaga. */
export function WaitlistPanel() {
  const list = useWaitlist();
  const remove = useRemoveWaitlistEntry();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<WaitlistEntry | null>(null);
  const [adding, setAdding] = useState(false);

  async function removeEntry(entry: WaitlistEntry) {
    const ok = await confirm({
      title: `Tirar ${entry.patient_name} da lista?`,
      description: "A pessoa deixa de ser sugerida para encaixes. Dá para pôr de novo quando quiser.",
      confirmLabel: "Tirar da lista",
    });
    if (ok) remove.mutate(entry.id);
  }

  const entries = list.data ?? [];
  return (
    <section aria-labelledby="waitlist-title" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="waitlist-title" className="text-lg font-medium tracking-tight">
            Lista de espera
          </h2>
          <p className="max-w-[62ch] text-sm text-muted-foreground">
            Quem quer um horário que ainda não tem. Quando uma sessão é cancelada ou o paciente avisa que não vai, use
            &ldquo;Encaixar da lista&rdquo; no detalhe da sessão.
          </p>
        </div>
        <Button onClick={() => setAdding(true)} leftIcon={<Plus className="h-4 w-4" />}>
          Adicionar à lista
        </Button>
      </div>

      {list.isLoading ? (
        <div className="grid gap-2" aria-busy="true" aria-label="Carregando a lista de espera">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-[74px] animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : list.isError ? (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 text-sm">
          Não foi possível carregar a lista de espera.{" "}
          <button type="button" onClick={() => list.refetch()} className="font-medium text-primary hover:underline">
            Tentar de novo
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card">
          <EmptyState
            icon={<Hourglass />}
            title="Ninguém esperando horário"
            description="Ponha aqui quem quer encaixe ou um horário melhor. O sistema sugere a pessoa quando abrir uma vaga que combine."
            action={
              <Button variant="outline" onClick={() => setAdding(true)} leftIcon={<Plus className="h-4 w-4" />}>
                Adicionar à lista
              </Button>
            }
          />
        </div>
      ) : (
        <ol className="grid gap-2">
          {entries.map((entry, index) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary font-mono text-xs text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{entry.patient_name}</p>
                <p className="text-xs text-muted-foreground">
                  {describePreferences(entry)} · {waitingFor(entry.created_at)}
                </p>
                {entry.notes ? <p className="mt-0.5 truncate text-xs text-muted-foreground">“{entry.notes}”</p> : null}
              </div>
              {entry.last_offer ? (
                <span
                  className={cn("rounded-full px-2.5 py-0.5 text-xs", OFFER_TONE[entry.last_offer.status])}
                  title={`Vaga de ${short.format(new Date(entry.last_offer.start_time))}`}
                >
                  Última vaga: {entry.last_offer.status_display.toLowerCase()}
                </span>
              ) : null}
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setEditing(entry)}
                  aria-label={`Editar preferências de ${entry.patient_name}`}
                  data-hint="Editar preferências"
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void removeEntry(entry)}
                  aria-label={`Tirar ${entry.patient_name} da lista`}
                  data-hint="Tirar da lista"
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <WaitlistEntryModal open={adding || editing !== null} entry={editing} onClose={() => {
        setAdding(false);
        setEditing(null);
      }} />
    </section>
  );
}
