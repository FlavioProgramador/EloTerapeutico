"use client";

import { Archive, Download, Eye, FilePlus2, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatDate } from "@/lib/utils";

import { DOCUMENTS_PAGE_SIZE, type DocumentsWorkspaceController } from "../../hooks/use-documents-workspace";
import { canRequestSignature } from "../../signature-rules";
import type { GeneratedDocument } from "../../types";
import { isSendable } from "../bulk-send";
import { GeneratePdf } from "../generate-pdf";
import { hasGeneratedFilters } from "../generated-filters";
import { RequestSignature, SignatureState } from "../request-signature";
import { DeliveryState, SendToPatientMenu } from "../send-to-patient-menu";
import {
  cardClass,
  dangerIconButtonClass,
  EmptyState,
  ErrorState,
  focusRingClass,
  iconButtonClass,
  LoadingState,
  Pagination,
  SectionHeader,
  StatusBadge,
  totalPages,
} from "./workspace-states";

/** Documentos emitidos: situação, PDF, envio ao paciente e seleção para envio em lote. */
export function GeneratedSection({ ws }: { ws: DocumentsWorkspaceController }) {
  const { generatedQuery } = ws;
  const count = generatedQuery.data?.count ?? 0;
  const filtered = hasGeneratedFilters(ws.issuedFilters) || ws.hasIssuedSearch;

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Todos os documentos"
        description="Acompanhe rascunhos, PDFs concluídos, falhas e documentos arquivados."
      >
        <Button size="sm" leftIcon={<FilePlus2 className="h-4 w-4" />} onClick={() => ws.setGenerateModalOpen(true)}>
          Gerar documento
        </Button>
      </SectionHeader>
      {generatedQuery.isLoading ? (
        <LoadingState />
      ) : generatedQuery.isError ? (
        <ErrorState onRetry={() => generatedQuery.refetch()} />
      ) : generatedQuery.data?.results.length === 0 && filtered ? (
        <EmptyState
          title="Nenhum documento com esses filtros"
          description="Mude o paciente, a situação ou o período, ou limpe os filtros para ver todos."
          primaryLabel="Limpar filtros"
          onPrimary={ws.clearIssuedFilters}
          icon={FileText}
        />
      ) : generatedQuery.data?.results.length === 0 ? (
        <EmptyState
          title="Nenhum documento gerado"
          description="Documentos emitidos pelos profissionais aparecerão aqui com histórico e status."
          primaryLabel="Gerar primeiro documento"
          onPrimary={() => ws.setGenerateModalOpen(true)}
          icon={FileText}
        />
      ) : (
        <div className={`overflow-hidden ${cardClass}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[62rem] text-left text-xs">
              <thead className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                <tr>
                  {ws.canSend && (
                    <th className="w-10 py-3 pl-4">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os documentos prontos desta página"
                        checked={ws.allSelected}
                        disabled={!ws.sendableIds.length}
                        onChange={ws.toggleAllSelected}
                        className={`size-4 accent-primary ${focusRingClass}`}
                      />
                    </th>
                  )}
                  <th className="px-3 py-3">Documento</th>
                  <th className="px-3 py-3">Paciente</th>
                  <th className="px-3 py-3">Profissional</th>
                  <th className="px-3 py-3">Tipo</th>
                  <th className="px-3 py-3">Emissão</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Com o paciente</th>
                  <th className="px-3 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {generatedQuery.data?.results.map((document) => (
                  <GeneratedRow key={document.public_id} document={document} ws={ws} />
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

function GeneratedRow({ document, ws }: { document: GeneratedDocument; ws: DocumentsWorkspaceController }) {
  const confirm = useConfirm();
  const isSelected = ws.selected.includes(document.public_id);

  const archive = async () => {
    if (
      await confirm({
        title: "Arquivar este documento?",
        description: `“${document.title}” deixa de aparecer na lista de documentos.`,
        confirmLabel: "Arquivar",
        tone: "danger",
      })
    ) {
      ws.generatedAction.mutate({ publicId: document.public_id, action: "archive" });
    }
  };

  return (
    <tr className={`hover:bg-secondary/20 ${isSelected ? "bg-primary/5" : ""}`}>
      {ws.canSend && (
        <td className="w-10 py-3 pl-4">
          {isSendable(document) && (
            <input
              type="checkbox"
              aria-label={`Selecionar ${document.title}`}
              checked={isSelected}
              onChange={() => ws.toggleSelected(document.public_id)}
              className={`size-4 accent-primary ${focusRingClass}`}
            />
          )}
        </td>
      )}
      <td className="px-3 py-3">
        <strong className="block text-foreground">{document.title}</strong>
        <span className="mt-1 block font-mono text-xs text-muted-foreground">{document.document_number}</span>
      </td>
      <td className="px-3 py-3 text-muted-foreground">{document.patient_name}</td>
      <td className="px-3 py-3 text-muted-foreground">{document.professional_name}</td>
      <td className="px-3 py-3 text-muted-foreground">{document.document_type_display}</td>
      <td className="px-3 py-3 text-muted-foreground">{formatDate(document.generated_at || document.created_at)}</td>
      <td className="px-3 py-3">
        <StatusBadge status={document.status} label={document.status_display} />
      </td>
      <td className="px-3 py-3">
        {/* Com pedido de assinatura, "Não enviado" confundiria: o link da assinatura já foi. */}
        {document.shared_at || document.downloaded_at || !document.signature ? <DeliveryState document={document} /> : null}
        {document.signature ? <SignatureState signature={document.signature} /> : null}
      </td>
      <td className="px-3 py-3">
        <div className="flex justify-end gap-1">
          <button
            type="button"
            onClick={() => ws.showDocumentDetail(document)}
            className={iconButtonClass}
            aria-label={`Visualizar ${document.title}`}
            data-hint="Visualizar"
          >
            <Eye className="h-4 w-4" />
          </button>
          {(document.status === "draft" || document.status === "failed") && (
            <GeneratePdf
              document={document}
              pending={ws.generatedAction.isPending}
              onGenerate={(includeSignature) =>
                ws.generatedAction.mutateAsync({
                  publicId: document.public_id,
                  action: "generate",
                  include_signature: includeSignature,
                })
              }
            />
          )}
          {document.status === "completed" && (
            <button
              type="button"
              onClick={() => ws.downloadDocument(document)}
              className={`rounded-md p-2 text-emerald-300 hover:bg-emerald-500/10 ${focusRingClass}`}
              aria-label={`Baixar ${document.title}`}
              data-hint="Baixar PDF"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
          {document.status === "completed" && ws.canSend && <SendToPatientMenu document={document} />}
          {ws.canSend && canRequestSignature(document) && <RequestSignature document={document} />}
          {document.status !== "archived" && (
            <button
              type="button"
              onClick={archive}
              className={dangerIconButtonClass}
              aria-label={`Arquivar ${document.title}`}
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
