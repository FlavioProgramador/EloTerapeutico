import { ArrowRight, Check } from "lucide-react";

import { cn } from "@/lib/utils";

import { CHECKLIST_TEXT, checklistProgress, type ChecklistId, type ChecklistStep } from "../fiscal-rules";

/** Passos da nota fiscal. Só o próximo ganha destaque, para não virar uma lista de pendências. */
export function FiscalChecklist({ steps, action }: { steps: ChecklistStep[]; action?: (id: ChecklistId) => React.ReactNode }) {
  const { done, total, next } = checklistProgress(steps);
  return (
    <div>
      <p className="text-xs text-muted-foreground">
        {done} de {total} prontos
      </p>
      <ol className="mt-2 grid gap-1">
        {steps.map((step) => {
          const text = CHECKLIST_TEXT[step.id];
          const current = step.id === next;
          return (
            <li key={step.id} className={cn("flex items-center gap-3 rounded-xl px-3 py-2", current && "bg-primary/5")}>
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full border",
                  step.done ? "border-success bg-success-soft text-success" : current ? "border-primary text-primary" : "border-border text-muted-foreground",
                )}
              >
                {step.done ? <Check className="size-3.5" /> : <ArrowRight className="size-3" />}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className={step.done ? "text-muted-foreground" : "font-medium text-foreground"}>{text.title}</span>
                <span className="sr-only">{step.done ? " (pronto)" : " (falta)"}</span>
                {current ? <span className="block text-xs text-muted-foreground">{text.note}</span> : null}
              </span>
              {current && action ? action(step.id) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
