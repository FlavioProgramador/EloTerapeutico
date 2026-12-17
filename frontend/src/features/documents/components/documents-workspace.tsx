"use client";

import { ClipboardList, FileText, Library } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";

import { type DocumentsTab, useDocumentsWorkspace } from "../hooks/use-documents-workspace";
import { DocumentTemplateModal, EvolutionTemplateModal } from "./document-template-modal";
import { GenerateDocumentModal } from "./generate-document-modal";
import { EvolutionSection } from "./workspace/evolution-section";
import { GeneratedSection } from "./workspace/generated-section";
import { LibrarySection } from "./workspace/library-section";
import { DocumentDetailModal, TemplatePreviewModal } from "./workspace/preview-modals";
import { TemplatesSection } from "./workspace/templates-section";
import { WorkspaceToolbar } from "./workspace/workspace-toolbar";

const tabs: Array<{ value: DocumentsTab; label: string; icon: typeof FileText }> = [
  { value: "templates", label: "Modelos", icon: Library },
  { value: "generated", label: "Emitidos", icon: FileText },
  { value: "evolution", label: "Modelos de evolução", icon: ClipboardList },
];

/** Tela de Documentos: só compõe; estado e regras ficam em useDocumentsWorkspace. */
export function DocumentsWorkspace() {
  const ws = useDocumentsWorkspace();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documentos"
        description="Modelos e documentos emitidos para pacientes: declarações, relatórios e encaminhamentos."
      />

      <SegmentedTabs
        ariaLabel="Seções de documentos"
        value={ws.libraryOpen ? ("library" as DocumentsTab) : ws.tab}
        onChange={(value) => ws.navigate(value)}
        items={tabs
          .filter((item) => ws.seesIssued || item.value !== "generated")
          .map((item) => ({ id: item.value, label: item.label, icon: item.icon }))}
      />

      <WorkspaceToolbar ws={ws} />

      {ws.libraryOpen ? (
        <LibrarySection ws={ws} />
      ) : ws.tab === "templates" ? (
        <TemplatesSection ws={ws} />
      ) : ws.tab === "generated" ? (
        <GeneratedSection ws={ws} />
      ) : (
        <EvolutionSection ws={ws} />
      )}

      <DocumentTemplateModal
        open={ws.templateModalOpen || Boolean(ws.fromLia)}
        onClose={ws.closeTemplateModal}
        initial={ws.editingTemplate}
        draft={ws.templateModalOpen ? null : ws.fromLia?.value}
        placeholders={ws.placeholdersQuery.data ?? []}
        submitting={ws.templateSubmitting}
        onSubmit={ws.saveTemplate}
      />

      <EvolutionTemplateModal
        open={ws.evolutionModalOpen}
        onClose={ws.closeEvolutionModal}
        initial={ws.editingEvolution}
        submitting={ws.evolutionSubmitting}
        onSubmit={ws.saveEvolution}
      />

      <GenerateDocumentModal
        open={ws.generateModalOpen}
        onClose={() => ws.setGenerateModalOpen(false)}
        patients={ws.patientsQuery.data?.results ?? []}
        templates={ws.activeTemplatesQuery.data?.results ?? []}
        initialPatientId={ws.initialPatientId}
        session={ws.session}
        submitting={ws.generateSubmitting}
        onCreate={ws.createDocument}
      />

      <TemplatePreviewModal preview={ws.preview} onClose={ws.closePreview} />
      <DocumentDetailModal document={ws.selectedDocument} onClose={ws.closeDocumentDetail} />
    </div>
  );
}
