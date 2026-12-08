"use client";

import { useId, useState } from "react";
import { AlertTriangle, Check, Copy, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useAnamnesisSummary, useClinicalDrafts } from "@/features/assistant/clinical-drafts";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

/**
 * Resumo da anamnese com a Lia, para ler antes da primeira sessão. Só aparece
 * quando o dono da clínica ligou os rascunhos clínicos. O resumo volta para
 * revisão e só pode ser copiado depois do "Li e conferi". Nada é salvo.
 */
export function LiaSummary({ submissionId, isScale }: { submissionId: number; isScale: boolean }) {
  const state = useClinicalDrafts(!isScale);
  const mutation = useAnamnesisSummary();
  const [reviewed, setReviewed] = useState(false);
  const [copied, setCopied] = useState(false);
  const checkId = useId();

  if (isScale || !state.data?.enabled || !state.data.available) return null;
  const result = mutation.data;

  async function copy() {
    if (!result || !reviewed) return;
    try {
      await navigator.clipboard.writeText(result.summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
      toast.success("Resumo copiado. Cole na evolução e ajuste o que precisar.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  }

  if (!result) {
    return (
      <div className="space-y-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setReviewed(false);
            mutation.mutate(submissionId);
          }}
          disabled={mutation.isPending}
          leftIcon={
            mutation.isPending ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
            )
          }
        >
          {mutation.isPending ? "Resumindo..." : "Resumir com a Lia"}
        </Button>
        {mutation.isError ? (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
            {getPublicErrorMessage(mutation.error, "A Lia não conseguiu montar o resumo. Tente de novo.")}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <section aria-label="Resumo da Lia para revisar" className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          Resumo da Lia: confira com as respostas
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Gerado por IA só a partir do que o paciente respondeu. Não é avaliação clínica: a Lia pode errar, omitir ou mudar o
          sentido. Nada é salvo.
        </p>
        {result.other_patients ? (
          <p className="mt-1 text-xs text-warning">O texto cita outra pessoa atendida, que aparece como [P2], [P3]...</p>
        ) : null}
      </div>
      <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-3 text-sm leading-relaxed">
        {result.summary}
      </div>
      {result.unanswered.length ? (
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Sem resposta:</span> {result.unanswered.join("; ")}
        </p>
      ) : null}
      <label htmlFor={checkId} className="flex items-start gap-2 text-xs">
        <input
          id={checkId}
          type="checkbox"
          checked={reviewed}
          onChange={(event) => setReviewed(event.target.checked)}
          className="mt-0.5 size-3.5 accent-[hsl(var(--primary))]"
        />
        Li e conferi o resumo com as respostas do paciente.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!reviewed}
          leftIcon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          onClick={() => void copy()}
        >
          {copied ? "Copiado" : "Copiar resumo"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => mutation.reset()}>
          Descartar
        </Button>
      </div>
    </section>
  );
}
