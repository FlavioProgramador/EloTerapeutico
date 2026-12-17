"use client";

import { Modal } from "@/components/ui/modal";

import type { TemplatePreview } from "../../hooks/use-documents-workspace";
import type { GeneratedDocument } from "../../types";
import { StatusBadge } from "./workspace-states";

// O HTML vem do backend, renderizado a partir do modelo e já sanitizado lá.
export function TemplatePreviewModal({
  preview,
  onClose,
}: {
  preview: TemplatePreview | null;
  onClose: () => void;
}) {
  return (
    <Modal
      isOpen={Boolean(preview)}
      onClose={onClose}
      title={preview?.title ?? "Prévia"}
      description="Prévia com dados demonstrativos ou do paciente selecionado."
      className="max-w-3xl"
    >
      <article className="min-h-96 document-paper rounded-lg px-8 py-10 shadow-inner">
        {preview?.header_html && (
          <header
            className="mb-6 border-b border-slate-200 pb-4 text-sm"
            dangerouslySetInnerHTML={{ __html: preview.header_html }}
          />
        )}
        <div className="space-y-3 text-sm leading-7" dangerouslySetInnerHTML={{ __html: preview?.content_html ?? "" }} />
        {preview?.footer_html && (
          <footer
            className="mt-8 border-t border-slate-200 pt-4 text-xs"
            dangerouslySetInnerHTML={{ __html: preview.footer_html }}
          />
        )}
      </article>
    </Modal>
  );
}

export function DocumentDetailModal({
  document,
  onClose,
}: {
  document: GeneratedDocument | null;
  onClose: () => void;
}) {
  return (
    <Modal
      isOpen={Boolean(document)}
      onClose={onClose}
      title={document?.title ?? "Documento"}
      description={document?.document_number}
      className="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-4 text-xs sm:grid-cols-3">
          <div>
            <span className="text-muted-foreground">Paciente</span>
            <strong className="mt-1 block text-foreground">{document?.patient_name}</strong>
          </div>
          <div>
            <span className="text-muted-foreground">Profissional</span>
            <strong className="mt-1 block text-foreground">{document?.professional_name}</strong>
          </div>
          <div>
            <span className="text-muted-foreground">Status</span>
            <div className="mt-1">
              {document && <StatusBadge status={document.status} label={document.status_display} />}
            </div>
          </div>
        </div>
        {document?.content ? (
          <article
            className="min-h-72 document-paper rounded-lg px-8 py-10 text-sm leading-7"
            dangerouslySetInnerHTML={{ __html: document.content }}
          />
        ) : (
          <p className="rounded-lg border border-border p-6 text-center text-xs text-muted-foreground">
            Abra novamente após a atualização da listagem para carregar os detalhes completos.
          </p>
        )}
        {document?.failure_reason && (
          <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">{document.failure_reason}</p>
        )}
      </div>
    </Modal>
  );
}
