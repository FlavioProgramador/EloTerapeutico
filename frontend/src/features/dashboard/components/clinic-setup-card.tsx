"use client";

import Link from "next/link";
import { ArrowRight, Check, X } from "lucide-react";
import { toast } from "sonner";

import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

import { nextStep, stepText, useClinicSetup, useUpdateClinicSetup } from "../clinic-setup";

const CIRCUMFERENCE = 2 * Math.PI * 26;

function ProgressRing({ done, total }: { done: number; total: number }) {
  return (
    <div className="relative grid size-16 shrink-0 place-items-center">
      <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="32" cy="32" r="26" fill="none" strokeWidth="6" className="stroke-primary/15" />
        <circle
          cx="32"
          cy="32"
          r="26"
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          className={cn("stroke-primary transition-[stroke-dashoffset] duration-700", done === 0 && "opacity-0")}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - done / total)}
        />
      </svg>
      <span className="font-mono text-sm tabular-nums" aria-hidden="true">
        {done}/{total}
      </span>
    </div>
  );
}

/**
 * "Configure sua clínica": um passo por vez em destaque e os demais à vista.
 * O progresso vem do backend, então concluir um passo em qualquer tela já conta.
 */
export function ClinicSetupCard() {
  const setup = useClinicSetup(true);
  const update = useUpdateClinicSetup();
  const data = setup.data;
  // Ajuda inicial: carregando, com erro, dispensada ou concluída, não ocupa a tela.
  if (!data || data.dismissed) return null;
  const next = nextStep(data.steps);
  if (!next) return null;
  const text = stepText(next);

  async function save(payload: Parameters<typeof update.mutateAsync>[0], success?: () => void) {
    try {
      await update.mutateAsync(payload);
      success?.();
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  const dismiss = () =>
    save({ dismissed: true }, () =>
      toast.success("Passos dispensados.", {
        description: "Para trazer de volta: Configurações, Outras configurações.",
        action: { label: "Desfazer", onClick: () => void save({ dismissed: false }) },
      }),
    );

  return (
    <section aria-labelledby="clinic-setup-title" className="rounded-3xl border border-border bg-card p-5 sm:p-6">
      <div className="flex items-start gap-4">
        <ProgressRing done={data.done} total={data.total} />
        <div className="min-w-0 flex-1">
          <h2 id="clinic-setup-title" className="text-lg font-semibold tracking-tight">
            Configure sua clínica
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {data.done} de {data.total} passos concluídos
          </p>
        </div>
        <button
          type="button"
          onClick={() => void dismiss()}
          disabled={update.isPending}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[13px] text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
          Dispensar
        </button>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col justify-between gap-6 rounded-2xl bg-primary-soft p-5">
          <div>
            <p className="text-[13px] font-medium text-primary">Próximo passo</p>
            <p className="mt-2 text-2xl font-medium leading-tight tracking-tight text-foreground [text-wrap:balance]">{text.title}</p>
            <p className="mt-2 text-sm text-foreground/75">{text.note}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link
              href={text.href}
              className="group inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {text.action}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
            {next.id === "invoice" ? <SkipInvoice onClick={() => void save({ does_not_issue_invoices: true })} /> : null}
          </div>
        </div>

        <ol className="grid content-start gap-x-4 sm:grid-cols-2">
          {data.steps.map((step) => {
            const item = stepText(step);
            return (
              <li key={step.id} className={cn("border-b border-border last:border-0 sm:[&:nth-last-child(2)]:border-0", step.id === "invoice" && "flex flex-col items-start")}>
                <Link
                  href={item.href}
                  aria-current={step.id === next.id ? "step" : undefined}
                  className="group flex w-full min-w-0 flex-1 items-start gap-3 rounded-lg py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                      step.done ? "border-success bg-success text-white" : "border-muted-foreground/50",
                      step.id === next.id && "border-primary ring-4 ring-primary/15",
                    )}
                    aria-hidden="true"
                  >
                    {step.done ? <Check className="size-3" strokeWidth={3} /> : null}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block text-sm transition-colors group-hover:text-primary",
                        step.done ? "text-muted-foreground" : "font-medium",
                      )}
                    >
                      {item.title}
                      <span className="sr-only">{step.done ? " (concluído)" : ""}</span>
                    </span>
                    {step.id !== next.id ? <span className="block text-xs text-muted-foreground">{item.note}</span> : null}
                  </span>
                </Link>
                {step.id === "invoice" && step.skipped ? (
                  <button
                    type="button"
                    onClick={() => void save({ does_not_issue_invoices: false })}
                    className="mb-2 ml-8 -mt-2 shrink-0 rounded py-1 text-xs text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Desfazer
                  </button>
                ) : null}
                {step.id === "invoice" && !step.done && next.id !== "invoice" ? (
                  <span className="mb-2 ml-6 -mt-2">
                    <SkipInvoice onClick={() => void save({ does_not_issue_invoices: true })} />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function SkipInvoice({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded px-1.5 py-1 text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      Não emito nota
    </button>
  );
}
