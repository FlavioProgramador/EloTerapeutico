"use client";

import { Archive, CheckCircle2, ClipboardList, Copy, Edit3, Plus, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";

import type { DocumentsWorkspaceController } from "../../hooks/use-documents-workspace";
import type { EvolutionTemplate } from "../../types";
import {
  cardClass,
  dangerIconButtonClass,
  EmptyState,
  ErrorState,
  focusRingClass,
  iconButtonClass,
  LoadingState,
  SectionHeader,
  StatusBadge,
} from "./workspace-states";

const EVOLUTION_STATUS_LABEL = { active: "Ativo", archived: "Arquivado", inactive: "Inativo" } as const;

function evolutionStatus(template: EvolutionTemplate): keyof typeof EVOLUTION_STATUS_LABEL {
  if (template.archived_at) return "archived";
  return template.is_active ? "active" : "inactive";
}

/** Textos-base privados para o editor de evolução do prontuário. */
export function EvolutionSection({ ws }: { ws: DocumentsWorkspaceController }) {
  const { evolutionQuery } = ws;

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Templates de evolução"
        description="Modelos privados para agilizar o preenchimento das evoluções do prontuário."
      >
        <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => ws.openEvolutionEditor()}>
          Novo template
        </Button>
      </SectionHeader>
      {evolutionQuery.isLoading ? (
        <LoadingState />
      ) : evolutionQuery.isError ? (
        <ErrorState onRetry={() => evolutionQuery.refetch()} />
      ) : evolutionQuery.data?.length === 0 ? (
        <EmptyState
          title="Nenhum template de evolução"
          description="Crie textos-base para inserir no editor clínico sem apagar conteúdo já digitado."
          primaryLabel="Criar template"
          onPrimary={() => ws.openEvolutionEditor()}
          icon={ClipboardList}
        />
      ) : (
        <div className={`overflow-hidden ${cardClass}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-xs">
              <thead className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Nome</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Prévia</th>
                  <th className="px-4 py-3">Uso</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {evolutionQuery.data?.map((template) => (
                  <EvolutionRow key={template.id} template={template} ws={ws} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function EvolutionRow({ template, ws }: { template: EvolutionTemplate; ws: DocumentsWorkspaceController }) {
  const confirm = useConfirm();
  const status = evolutionStatus(template);

  const archive = async () => {
    if (
      await confirm({
        title: "Arquivar este template?",
        description: `“${template.name}” deixa de aparecer na lista de templates.`,
        confirmLabel: "Arquivar",
        tone: "danger",
      })
    ) {
      ws.evolutionAction.mutate({ id: template.id, action: "archive" });
    }
  };

  return (
    <tr className="hover:bg-secondary/20">
      <td className="px-4 py-3">
        <strong className="text-foreground">{template.name}</strong>
        {template.is_system && (
          <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-[8px] font-bold text-primary">SISTEMA</span>
        )}
      </td>
      <td className="px-4 py-3 text-muted-foreground">{template.category || "—"}</td>
      <td className="max-w-sm truncate px-4 py-3 text-muted-foreground">{template.content_preview}</td>
      <td className="px-4 py-3 text-muted-foreground">{template.usage_count}</td>
      <td className="px-4 py-3">
        <StatusBadge status={status} label={EVOLUTION_STATUS_LABEL[status]} />
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-1">
          <button
            type="button"
            onClick={() => ws.openEvolutionEditor(template)}
            disabled={template.is_system}
            className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40 ${focusRingClass}`}
            aria-label={`Editar ${template.name}`}
            data-hint="Editar"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => ws.evolutionAction.mutate({ id: template.id, action: "duplicate" })}
            className={iconButtonClass}
            aria-label={`Duplicar ${template.name}`}
            data-hint="Duplicar"
          >
            <Copy className="h-4 w-4" />
          </button>
          {!template.is_system && (
            <button
              type="button"
              onClick={() =>
                ws.evolutionAction.mutate({
                  id: template.id,
                  action: template.is_active ? "deactivate" : "activate",
                })
              }
              className={iconButtonClass}
              data-hint={template.is_active ? "Inativar" : "Ativar"}
              aria-label={template.is_active ? "Inativar" : "Ativar"}
            >
              {template.is_active ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            </button>
          )}
          {!template.is_system && (
            <button
              type="button"
              onClick={archive}
              className={dangerIconButtonClass}
              aria-label={`Arquivar ${template.name}`}
              data-hint="Arquivar"
            >
              <Archive className="h-4 w-4" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}
