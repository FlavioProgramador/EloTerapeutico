"use client";

import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import { useParams } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { useClinicalDrafts, useEvolutionDraft } from "@/features/assistant/clinical-drafts";
import { mergeDraft, notesProblem } from "@/features/assistant/evolution-draft-rules";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

/**
 * Rascunho de evolução com a Lia. Só aparece quando o dono da clínica ligou o
 * recurso. O texto do editor vai como anotações; o rascunho volta para
 * revisão e só entra no editor depois que a pessoa confirma que conferiu.
 * Nada é salvo aqui: a evolução continua sendo salva pelo botão de sempre.
 */
export function useLiaDraft({ content, onApply }: { content: string; onApply: (text: string) => void }) {
  const { patientId } = useParams<{ patientId: string }>();
  const patient = Number(patientId);
  const state = useClinicalDrafts(Number.isFinite(patient) && patient > 0);
  const mutation = useEvolutionDraft();
  const [problem, setProblem] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);

  const visible = Boolean(state.data?.enabled && state.data.available);

  function request() {
    const issue = notesProblem(content);
    setProblem(issue);
    setReviewed(false);
    if (issue) return;
    mutation.mutate({ patient, notes: content });
  }

  function apply(mode: "replace" | "append") {
    if (!mutation.data || !reviewed) return;
    onApply(mergeDraft(content, mutation.data.draft, mode));
    discard();
  }

  function discard() {
    mutation.reset();
    setReviewed(false);
    setProblem(null);
  }

  return { visible, request, apply, discard, mutation, problem, reviewed, setReviewed };
}

type LiaDraft = ReturnType<typeof useLiaDraft>;

export function LiaDraftButton({ lia, disabled }: { lia: LiaDraft; disabled?: boolean }) {
  if (!lia.visible) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={lia.request}
      disabled={disabled || lia.mutation.isPending}
      leftIcon={
        lia.mutation.isPending ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
        )
      }
    >
      {lia.mutation.isPending ? "Organizando..." : "Organizar com a Lia"}
    </Button>
  );
}

export function LiaDraftReview({ lia }: { lia: LiaDraft }) {
  const checkId = useId();
  if (!lia.visible) return null;

  if (lia.problem || lia.mutation.isError) {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs text-foreground">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
        {lia.problem ?? getPublicErrorMessage(lia.mutation.error, "A Lia não conseguiu montar o rascunho. Tente de novo.")}
      </p>
    );
  }

  const result = lia.mutation.data;
  if (!result) return null;

  return (
    <section aria-label="Rascunho da Lia para revisar" className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          Rascunho da Lia: revise antes de usar
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Gerado por IA só a partir das suas anotações. A Lia pode errar, omitir ou mudar o sentido: confira cada
          frase. Nada é salvo até você salvar a evolução.
        </p>
        {result.other_patients && (
          <p className="mt-1 text-xs text-warning">
            O texto cita outra pessoa atendida, que aparece como [P2], [P3]... Ajuste antes de salvar.
          </p>
        )}
      </div>

      <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-card p-3 text-sm leading-relaxed">
        {result.draft}
      </div>

      <label htmlFor={checkId} className="flex items-start gap-2 text-xs text-foreground">
        <input
          id={checkId}
          type="checkbox"
          checked={lia.reviewed}
          onChange={(event) => lia.setReviewed(event.target.checked)}
          className="mt-0.5 size-3.5 accent-[hsl(var(--primary))]"
        />
        Li e conferi o rascunho com o que aconteceu na sessão.
      </label>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={!lia.reviewed} onClick={() => lia.apply("replace")}>
          Substituir anotações
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!lia.reviewed} onClick={() => lia.apply("append")}>
          Anexar abaixo
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={lia.discard}>
          Descartar
        </Button>
      </div>
    </section>
  );
}
