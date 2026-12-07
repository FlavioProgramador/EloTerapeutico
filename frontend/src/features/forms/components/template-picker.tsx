"use client";

import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonText } from "@/components/ui/skeleton";
import { buildSteps, estimateMinutes } from "@/features/communications/public/form-steps";

import { previewFields, toEditor } from "../form-model";
import type { FormTemplate } from "../types";
import { useFormTemplates } from "../use-forms";

/** Modelos prontos, com o tempo que o paciente leva para responder. */
export function TemplatePicker({ onClose, onUse }: { onClose: () => void; onUse: (template: FormTemplate) => void }) {
  const templates = useFormTemplates({ page_size: 50 });
  return (
    <Modal isOpen onClose={onClose} title="Usar um modelo" description="Você pode mudar tudo antes de salvar." className="max-w-2xl">
      {templates.isLoading ? (
        <div aria-busy="true" className="grid gap-2">
          <SkeletonText className="h-16 rounded-xl" />
          <SkeletonText className="h-16 rounded-xl" />
          <span className="sr-only">Carregando modelos…</span>
        </div>
      ) : templates.isError ? (
        <div role="alert" className="grid justify-items-start gap-3 text-sm">
          Não foi possível carregar os modelos.
          <Button size="sm" variant="outline" onClick={() => void templates.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : templates.data?.results.length ? (
        <ul className="-mx-2 grid">
          {templates.data.results.map((template) => {
            const steps = buildSteps(previewFields(toEditor(template.fields_schema)));
            return (
              <li key={template.id}>
                <button
                  type="button"
                  onClick={() => onUse(template)}
                  className="flex w-full items-start gap-3.5 rounded-xl px-3 py-3 text-left transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <Sparkles className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">{template.name}</span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">{template.description}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {template.category_display} · {steps.length} perguntas · cerca de {estimateMinutes(steps)} min
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum modelo disponível.</p>
      )}
    </Modal>
  );
}
