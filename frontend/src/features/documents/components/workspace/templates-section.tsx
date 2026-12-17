"use client";

import { Archive, CheckCircle2, Copy, Edit3, Eye, Library, Plus, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatDate } from "@/lib/utils";

import { DOCUMENTS_PAGE_SIZE, type DocumentsWorkspaceController } from "../../hooks/use-documents-workspace";
import type { DocumentTemplate } from "../../types";
import {
  cardClass,
  dangerIconButtonClass,
  EmptyState,
  ErrorState,
  iconButtonClass,
  LoadingState,
  Pagination,
  SectionHeader,
  StatusBadge,
  totalPages,
} from "./workspace-states";

/** Modelos de documento da clínica: lista, edição, duplicação, ativação e arquivo. */
export function TemplatesSection({ ws }: { ws: DocumentsWorkspaceController }) {
  const { templatesQuery } = ws;
  const count = templatesQuery.data?.count ?? 0;

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Templates de documentos"
        description="Crie modelos de declarações, relatórios e encaminhamentos para geração automática."
      >
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Library className="h-4 w-4" />}
            onClick={() => ws.navigate("templates", { library: true })}
          >
            Biblioteca
          </Button>
          <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => ws.openTemplateEditor()}>
            Novo template
          </Button>
        </div>
      </SectionHeader>
      {templatesQuery.isLoading ? (
        <LoadingState />
      ) : templatesQuery.isError ? (
        <ErrorState onRetry={() => templatesQuery.refetch()} />
      ) : templatesQuery.data?.results.length === 0 ? (
        <EmptyState
          title="Nenhum template cadastrado"
          description="Crie um template personalizado ou importe um modelo pronto da biblioteca."
          secondaryLabel="Ver biblioteca"
          primaryLabel="Criar template"
          onSecondary={() => ws.navigate("templates", { library: true })}
          onPrimary={() => ws.openTemplateEditor()}
          icon={Library}
        />
      ) : (
        <div className={`overflow-hidden ${cardClass}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[58rem] text-left text-xs">
              <thead className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Nome</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Especialidade</th>
                  <th className="px-4 py-3">Atualização</th>
                  <th className="px-4 py-3">Uso</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {templatesQuery.data?.results.map((template) => (
                  <TemplateRow key={template.public_id} template={template} ws={ws} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {count > DOCUMENTS_PAGE_SIZE && (
        <Pagination page={ws.page} totalPages={totalPages(count, DOCUMENTS_PAGE_SIZE)} onChange={ws.setPage} />
      )}
    </section>
  );
}

function TemplateRow({ template, ws }: { template: DocumentTemplate; ws: DocumentsWorkspaceController }) {
  const confirm = useConfirm();
  const active = template.status === "active";

  const archive = async () => {
    if (
      await confirm({
        title: "Arquivar este template?",
        description: `“${template.name}” deixa de aparecer na lista de templates.`,
        confirmLabel: "Arquivar",
        tone: "danger",
      })
    ) {
      ws.templateAction.mutate({ publicId: template.public_id, action: "archive" });
    }
  };

  return (
    <tr className="hover:bg-secondary/20">
      <td className="px-4 py-3">
        <strong className="block text-foreground">{template.name}</strong>
        <span className="mt-1 block max-w-sm truncate text-xs text-muted-foreground">
          {template.content_preview || template.description}
        </span>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{template.category}</td>
      <td className="px-4 py-3 text-muted-foreground">{template.specialty || "—"}</td>
      <td className="px-4 py-3 text-muted-foreground">{formatDate(template.updated_at)}</td>
      <td className="px-4 py-3 text-muted-foreground">{template.usage_count}</td>
      <td className="px-4 py-3">
        <StatusBadge status={template.status} label={template.status_display} />
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-1">
          <button
            type="button"
            onClick={() => ws.showTemplatePreview(template)}
            className={iconButtonClass}
            aria-label={`Visualizar ${template.name}`}
            data-hint="Visualizar"
          >
            <Eye className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => ws.openTemplateEditor(template)}
            className={iconButtonClass}
            aria-label={`Editar ${template.name}`}
            data-hint="Editar"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => ws.templateAction.mutate({ publicId: template.public_id, action: "duplicate" })}
            className={iconButtonClass}
            aria-label={`Duplicar ${template.name}`}
            data-hint="Duplicar"
          >
            <Copy className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              ws.templateAction.mutate({
                publicId: template.public_id,
                action: active ? "deactivate" : "activate",
              })
            }
            className={iconButtonClass}
            data-hint={active ? "Inativar" : "Ativar"}
            aria-label={active ? "Inativar template" : "Ativar template"}
          >
            {active ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={archive}
            className={dangerIconButtonClass}
            aria-label={`Arquivar ${template.name}`}
            data-hint="Arquivar"
          >
            <Archive className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}
