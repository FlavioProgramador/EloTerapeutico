"use client";

import { ChevronLeft, Download, Eye, Search } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { DocumentsWorkspaceController } from "../../hooks/use-documents-workspace";
import { cardClass, EmptyState, ErrorState, focusRingClass, LoadingState } from "./workspace-states";

/** Biblioteca global: prévia e importação de modelos prontos. */
export function LibrarySection({ ws }: { ws: DocumentsWorkspaceController }) {
  const { libraryQuery } = ws;

  return (
    <section className="space-y-4">
      <div>
        <button
          type="button"
          onClick={() => ws.navigate("templates")}
          className={`mb-2 inline-flex items-center gap-1 rounded-md p-1 text-xs font-semibold text-muted-foreground hover:text-foreground ${focusRingClass}`}
        >
          <ChevronLeft className="h-4 w-4" /> Voltar aos modelos
        </button>
        <h2 className="text-[15px] font-medium text-foreground">Biblioteca de modelos</h2>
        <p className="text-xs text-muted-foreground">
          Modelos prontos para importar e personalizar sem alterar o original global.
        </p>
      </div>
      {libraryQuery.isLoading ? (
        <LoadingState />
      ) : libraryQuery.isError ? (
        <ErrorState onRetry={() => libraryQuery.refetch()} />
      ) : libraryQuery.data?.results.length === 0 ? (
        <EmptyState
          title="Nenhum modelo encontrado"
          description="Ajuste os filtros para visualizar outros modelos da biblioteca."
          primaryLabel="Limpar filtros"
          onPrimary={ws.clearLibraryFilters}
          icon={Search}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {libraryQuery.data?.results.map((template) => (
            <article
              key={template.public_id}
              className={`${cardClass} flex flex-col p-4 transition hover:-translate-y-0.5 hover:border-border-strong`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[15px] font-medium text-foreground">{template.name}</h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                    {template.description || template.content_preview}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-primary-soft px-2.5 py-0.5 text-xs text-primary">
                  {template.document_type_display}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {template.specialty && <span className="rounded-lg bg-secondary px-2 py-1">{template.specialty}</span>}
                <span className="rounded-lg bg-secondary px-2 py-1">{template.category}</span>
              </div>
              <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  isLoading={ws.previewLoading}
                  leftIcon={<Eye className="h-4 w-4" />}
                  onClick={() => ws.showTemplatePreview(template, true)}
                >
                  Visualizar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={ws.importLibrary.isPending}
                  leftIcon={<Download className="h-4 w-4" />}
                  onClick={() => ws.importLibrary.mutate(template.public_id)}
                >
                  Importar
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
