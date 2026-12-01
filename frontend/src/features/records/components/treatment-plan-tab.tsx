"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { cn, todayISO } from "@/lib/utils";

import { useClinicalEvolutions, useGoalMutations, useRecordSummary, useTreatmentGoals } from "../hooks/use-record-workspace";
import type { TreatmentGoal } from "../types";
import { GoalsTab } from "./goals-tab";

export interface GoalProgressEntry {
  id: number;
  progress: number;
  note: string;
  recorded_on: string;
  evolution: number | null;
  created_by: string;
  created_at: string;
}

const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });

export const planKeys = {
  progress: (goalId: number) => ["records", "goal-progress", goalId] as const,
  summary: (patientId: number) => ["records", "plan-summary", patientId] as const,
};

/** Aba "Plano terapêutico": metas, acompanhamento sessão a sessão e o resumo para reavaliação. */
export function TreatmentPlanTab({ patientId }: { patientId: number }) {
  const goals = useTreatmentGoals(patientId);
  const summary = useRecordSummary(patientId);
  const mutations = useGoalMutations(patientId);
  const [tracking, setTracking] = useState<TreatmentGoal | null>(null);

  if (goals.isError) {
    return (
      <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
        Não foi possível carregar o plano terapêutico.{" "}
        <button type="button" className="font-medium underline" onClick={() => goals.refetch()}>
          Tentar de novo
        </button>
      </p>
    );
  }

  if (!summary.data) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" aria-busy="true" aria-label="Carregando plano" />;
  }

  return (
    <>
      <GoalsTab
        goals={goals.data ?? []}
        summary={summary.data}
        loading={goals.isLoading}
        creating={mutations.create.isPending}
        updating={mutations.update.isPending || mutations.archive.isPending}
        onCreate={async (payload) => {
          await mutations.create.mutateAsync(payload);
        }}
        onUpdate={async (id, payload) => {
          await mutations.update.mutateAsync({ id, payload });
        }}
        onArchive={async (id) => {
          await mutations.archive.mutateAsync(id);
        }}
        onRecordProgress={setTracking}
        headerActions={
          <Link
            href={`/dashboard/records/${patientId}/plano`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Resumo do plano
          </Link>
        }
      />
      {tracking ? <ProgressModal patientId={patientId} goal={tracking} onClose={() => setTracking(null)} /> : null}
    </>
  );
}

function ProgressModal({ patientId, goal, onClose }: { patientId: number; goal: TreatmentGoal; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState(goal.progress);
  const [note, setNote] = useState("");
  const [recordedOn, setRecordedOn] = useState(todayISO());
  const [evolution, setEvolution] = useState("");
  const evolutions = useClinicalEvolutions(patientId, 1);
  const history = useQuery({
    queryKey: planKeys.progress(goal.id),
    queryFn: async () => (await api.get<GoalProgressEntry[]>(`records/goals/${goal.id}/progress/`)).data,
  });
  const save = useMutation({
    mutationFn: async () =>
      (
        await api.post<GoalProgressEntry>(`records/goals/${goal.id}/progress/`, {
          progress,
          note,
          recorded_on: recordedOn,
          evolution: evolution ? Number(evolution) : null,
        })
      ).data,
    onSuccess: () => {
      toast.success("Acompanhamento registrado.");
      void queryClient.invalidateQueries({ queryKey: ["records"] });
      onClose();
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível registrar o acompanhamento.")),
  });

  // Portal no body: o prontuário tem camadas que cobririam o modal.
  return createPortal(
    <Modal isOpen onClose={onClose} title="Registrar acompanhamento" description={goal.title} className="max-w-xl">
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor="goal-progress" className="flex items-center justify-between text-sm font-medium">
            Progresso <span className="tabular-nums text-primary">{progress}%</span>
          </label>
          <input
            id="goal-progress"
            type="range"
            min={0}
            max={100}
            step={5}
            value={progress}
            onChange={(event) => setProgress(Number(event.target.value))}
            className="accent-[hsl(var(--primary))]"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Data
            <input
              type="date"
              max={todayISO()}
              value={recordedOn}
              onChange={(event) => setRecordedOn(event.target.value)}
              className={cn("mt-1.5", fieldControlClass)}
            />
          </label>
          <label className="text-sm font-medium">
            Sessão (opcional)
            <select
              value={evolution}
              onChange={(event) => setEvolution(event.target.value)}
              className={cn("mt-1.5", fieldControlClass)}
            >
              <option value="">Sem vínculo</option>
              {(evolutions.data?.results ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  Evolução de {day.format(new Date(`${item.session_date}T12:00:00`))}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="text-sm font-medium">
          O que mudou (opcional)
          <textarea
            rows={3}
            maxLength={4000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Ex.: conseguiu aplicar a estratégia combinada duas vezes na semana."
            className={cn("mt-1.5 min-h-20", fieldControlClass)}
          />
        </label>

        <div className="rounded-xl border border-border bg-background/60 p-3">
          <p className="text-xs font-semibold text-muted-foreground">Histórico</p>
          {history.isLoading ? (
            <div className="mt-2 h-10 animate-pulse rounded-lg bg-muted" />
          ) : (history.data ?? []).length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">Primeiro registro desta meta.</p>
          ) : (
            <ol className="mt-2 grid max-h-36 gap-1.5 overflow-y-auto">
              {[...(history.data ?? [])].reverse().map((entry) => (
                <li key={entry.id} className="flex gap-2 text-xs">
                  <span className="w-24 shrink-0 text-muted-foreground">
                    {day.format(new Date(`${entry.recorded_on}T12:00:00`))}
                  </span>
                  <span className="w-10 shrink-0 font-semibold tabular-nums">{entry.progress}%</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground" title={entry.note}>
                    {entry.note || "—"}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={save.isPending}>
            Registrar
          </Button>
        </div>
      </form>
    </Modal>,
    document.body,
  );
}
