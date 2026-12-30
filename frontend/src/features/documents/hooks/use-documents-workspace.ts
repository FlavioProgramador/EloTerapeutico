"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { useOrganization } from "@/contexts/organization";
import { useAppointment } from "@/features/agenda/hooks/use-agenda";
import { can } from "@/features/organizations/capabilities";
import { usePatients } from "@/features/patients/hooks/use-patients";
import { extractApiError } from "@/lib/utils";

import { BATCH_LIMIT, isSendable } from "../components/bulk-send";
import {
  EMPTY_GENERATED_FILTERS,
  type GeneratedFilterValues,
} from "../components/generated-filters";
import { LIA_DRAFT_PARAM, LIA_DRAFT_VALUE, liaTemplateDraft } from "../lia-template-draft";
import { documentsService } from "../services/documents.service";
import { sessionLabel } from "../session-document";
import type {
  DocumentTemplate,
  DocumentTemplatePayload,
  EvolutionTemplate,
  EvolutionTemplatePayload,
  GeneratedDocument,
} from "../types";
import {
  useCreateDocumentTemplate,
  useCreateEvolutionTemplate,
  useCreateGeneratedDocument,
  useDocumentLibrary,
  useDocumentTemplates,
  useEvolutionTemplateAction,
  useEvolutionTemplates,
  useGeneratedDocumentAction,
  useGeneratedDocuments,
  useImportLibraryTemplate,
  usePlaceholders,
  useTemplateAction,
  useUpdateDocumentTemplate,
  useUpdateEvolutionTemplate,
} from "./use-documents";

export type DocumentsTab = "templates" | "generated" | "evolution";

export const DOCUMENTS_PAGE_SIZE = 20;

export type TemplatePreview = {
  title: string;
  header_html: string;
  content_html: string;
  footer_html: string;
};

export type CreateDocumentPayload = {
  template_public_id: string;
  patient_id: number;
  title?: string;
  local_emissao?: string;
  appointment_id?: number;
};

/**
 * Estado, consultas e ações da tela de Documentos. A tela e as seções só
 * desenham: a permissão de ver emitidos, o rascunho da Lia, a seleção do envio
 * em lote e a sincronia com a URL ficam aqui.
 */
export function useDocumentsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeMembership } = useOrganization();
  const seesIssued = can(activeMembership, "documents.view_issued");
  const canSend = can(activeMembership, "documents.manage");
  // Modelo que a Lia escreveu na conversa: abre o editor preenchido, sem salvar nada.
  const liaRaw = useSyncExternalStore(liaTemplateDraft.subscribe, liaTemplateDraft.snapshot, () => null);
  const [liaClosed, setLiaClosed] = useState<number | null>(null);
  const liaDraft = useMemo(() => liaTemplateDraft.parse(liaRaw), [liaRaw]);
  const fromLia =
    canSend && searchParams.get(LIA_DRAFT_PARAM) === LIA_DRAFT_VALUE && liaDraft && liaDraft.savedAt !== liaClosed
      ? liaDraft
      : null;
  const requestedTab = (searchParams.get("tab") as DocumentsTab) || "templates";
  const tab: DocumentsTab = requestedTab === "generated" && !seesIssued ? "templates" : requestedTab;
  const libraryOpen = searchParams.get("library") === "true";
  const initialPatientId = Number(searchParams.get("patient") || 0) || undefined;
  const sessionId = Number(searchParams.get("sessao") || 0) || undefined;
  const sessionQuery = useAppointment(sessionId);
  const session = sessionQuery.data
    ? {
        id: sessionQuery.data.id,
        patientId: sessionQuery.data.patient,
        label: sessionLabel(sessionQuery.data.start_time, sessionQuery.data.end_time, sessionQuery.data.modality_display),
      }
    : undefined;

  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [specialtyFilter, setSpecialtyFilter] = useState("");
  const [issuedFilters, setIssuedFilters] = useState<GeneratedFilterValues>({
    ...EMPTY_GENERATED_FILTERS,
    patient: initialPatientId,
  });
  const issuedRangeValid = !(
    issuedFilters.dateFrom &&
    issuedFilters.dateTo &&
    issuedFilters.dateFrom > issuedFilters.dateTo
  );
  const [page, setPage] = useState(1);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [evolutionModalOpen, setEvolutionModalOpen] = useState(false);
  const [generateModalOpen, setGenerateModalOpen] = useState(Boolean(initialPatientId));
  const [editingTemplate, setEditingTemplate] = useState<DocumentTemplate | null>(null);
  const [editingEvolution, setEditingEvolution] = useState<EvolutionTemplate | null>(null);
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<GeneratedDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const commonFilters = useMemo(
    () => ({
      search: search || undefined,
      status: statusFilter || undefined,
      document_type: typeFilter || undefined,
      specialty: specialtyFilter || undefined,
      page,
      page_size: DOCUMENTS_PAGE_SIZE,
    }),
    [page, search, specialtyFilter, statusFilter, typeFilter],
  );

  const templatesQuery = useDocumentTemplates(commonFilters);
  const libraryQuery = useDocumentLibrary(commonFilters);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const generatedQuery = useGeneratedDocuments(
    {
      search: search || undefined,
      status: statusFilter || undefined,
      document_type: typeFilter || undefined,
      patient: issuedFilters.patient,
      delivery: issuedFilters.delivery || undefined,
      date_from: issuedRangeValid ? issuedFilters.dateFrom || undefined : undefined,
      date_to: issuedRangeValid ? issuedFilters.dateTo || undefined : undefined,
      page,
      page_size: DOCUMENTS_PAGE_SIZE,
    },
    seesIssued,
  );
  const evolutionQuery = useEvolutionTemplates({
    search: search || undefined,
    status: statusFilter || undefined,
    specialty: specialtyFilter || undefined,
  });
  // Só o que está na página e pode ir ao paciente; trocar filtro ou página limpa o resto sozinho.
  const sendableIds = (generatedQuery.data?.results ?? []).filter(isSendable).map((item) => item.public_id);
  const selected = selectedIds.filter((id) => sendableIds.includes(id));
  const allSelected = sendableIds.length > 0 && selected.length === sendableIds.length;
  function toggleSelected(id: string) {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : current.length < BATCH_LIMIT
          ? [...current, id]
          : current,
    );
  }
  function toggleAllSelected() {
    setSelectedIds(allSelected ? [] : sendableIds.slice(0, BATCH_LIMIT));
  }
  const placeholdersQuery = usePlaceholders();
  const patientsQuery = usePatients({ status: "active", page_size: 100 });
  const activeTemplatesQuery = useDocumentTemplates({ status: "active", page_size: 100 });

  const createTemplate = useCreateDocumentTemplate();
  const updateTemplate = useUpdateDocumentTemplate();
  const templateAction = useTemplateAction();
  const importLibrary = useImportLibraryTemplate();
  const createGenerated = useCreateGeneratedDocument();
  const generatedAction = useGeneratedDocumentAction();
  const createEvolution = useCreateEvolutionTemplate();
  const updateEvolution = useUpdateEvolutionTemplate();
  const evolutionAction = useEvolutionTemplateAction();

  const navigate = (nextTab: DocumentsTab, options?: { library?: boolean }) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", nextTab);
    if (options?.library) params.set("library", "true");
    else params.delete("library");
    params.delete("patient");
    params.delete("sessao");
    router.replace(`/dashboard/documentos?${params.toString()}`);
    setPage(1);
  };

  const updateSearch = (value: string) => {
    setSearch(value);
    setPage(1);
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set("search", value);
    else params.delete("search");
    router.replace(`/dashboard/documentos?${params.toString()}`);
  };

  const changeStatusFilter = (value: string) => {
    setStatusFilter(value);
    setPage(1);
  };
  const changeTypeFilter = (value: string) => {
    setTypeFilter(value);
    setPage(1);
  };
  const changeSpecialtyFilter = (value: string) => {
    setSpecialtyFilter(value);
    setPage(1);
  };
  const changeIssuedFilters = (next: GeneratedFilterValues) => {
    setIssuedFilters(next);
    setPage(1);
  };

  const clearLibraryFilters = () => {
    setSearch("");
    setStatusFilter("");
    setTypeFilter("");
    setSpecialtyFilter("");
  };
  const clearIssuedFilters = () => {
    setIssuedFilters(EMPTY_GENERATED_FILTERS);
    setStatusFilter("");
    setTypeFilter("");
    updateSearch("");
  };
  const hasIssuedSearch = Boolean(search || statusFilter || typeFilter);

  const openTemplateEditor = async (template?: DocumentTemplate) => {
    if (!template) {
      setEditingTemplate(null);
      setTemplateModalOpen(true);
      return;
    }
    try {
      const complete = template.content ? template : await documentsService.getTemplate(template.public_id);
      setEditingTemplate(complete);
      setTemplateModalOpen(true);
    } catch (error) {
      toast.error(extractApiError(error));
    }
  };

  const closeTemplateModal = () => {
    setTemplateModalOpen(false);
    setEditingTemplate(null);
    if (fromLia && !templateModalOpen) {
      setLiaClosed(fromLia.savedAt);
      liaTemplateDraft.clear();
      const params = new URLSearchParams(searchParams.toString());
      params.delete(LIA_DRAFT_PARAM);
      router.replace(`/dashboard/documentos?${params.toString()}`);
    }
  };

  const saveTemplate = async (payload: DocumentTemplatePayload) => {
    if (editingTemplate) {
      await updateTemplate.mutateAsync({ publicId: editingTemplate.public_id, payload });
    } else {
      await createTemplate.mutateAsync(payload);
    }
    closeTemplateModal();
  };

  const openEvolutionEditor = (template: EvolutionTemplate | null = null) => {
    setEditingEvolution(template);
    setEvolutionModalOpen(true);
  };

  const closeEvolutionModal = () => {
    setEvolutionModalOpen(false);
    setEditingEvolution(null);
  };

  const saveEvolution = async (payload: EvolutionTemplatePayload) => {
    if (editingEvolution) {
      await updateEvolution.mutateAsync({ id: editingEvolution.id, payload });
    } else {
      await createEvolution.mutateAsync(payload);
    }
    closeEvolutionModal();
  };

  const showTemplatePreview = async (template: DocumentTemplate, library = false) => {
    setPreviewLoading(true);
    try {
      const result = await documentsService.previewTemplate(
        template.public_id,
        initialPatientId ? { patient_id: initialPatientId } : undefined,
        library,
      );
      setPreview(result);
    } catch (error) {
      toast.error(extractApiError(error));
    } finally {
      setPreviewLoading(false);
    }
  };

  const showDocumentDetail = async (document: GeneratedDocument) => {
    try {
      const detail = await documentsService.getGenerated(document.public_id);
      setSelectedDocument(detail);
    } catch (error) {
      toast.error(extractApiError(error));
    }
  };

  const downloadDocument = async (document: GeneratedDocument) => {
    try {
      await documentsService.downloadGenerated(document.public_id, `${document.document_number}.pdf`);
    } catch (error) {
      toast.error(extractApiError(error));
    }
  };

  const createDocument = async (payload: CreateDocumentPayload, generateNow: boolean, includeSignature = false) => {
    const created = await createGenerated.mutateAsync(payload);
    if (generateNow) {
      await generatedAction.mutateAsync({
        publicId: created.public_id,
        action: "generate",
        include_signature: includeSignature,
      });
    }
    setGenerateModalOpen(false);
    navigate("generated");
    return created as GeneratedDocument;
  };

  return {
    // permissões e navegação
    seesIssued,
    canSend,
    tab,
    libraryOpen,
    navigate,
    initialPatientId,
    session,
    // filtros
    search,
    statusFilter,
    typeFilter,
    specialtyFilter,
    issuedFilters,
    hasIssuedSearch,
    updateSearch,
    changeStatusFilter,
    changeTypeFilter,
    changeSpecialtyFilter,
    changeIssuedFilters,
    clearLibraryFilters,
    clearIssuedFilters,
    page,
    setPage,
    // consultas
    templatesQuery,
    libraryQuery,
    generatedQuery,
    evolutionQuery,
    placeholdersQuery,
    patientsQuery,
    activeTemplatesQuery,
    // seleção para envio em lote
    sendableIds,
    selected,
    allSelected,
    toggleSelected,
    toggleAllSelected,
    clearSelection: () => setSelectedIds([]),
    // ações
    templateAction,
    importLibrary,
    generatedAction,
    evolutionAction,
    // modelos de documento
    fromLia,
    templateModalOpen,
    editingTemplate,
    openTemplateEditor,
    closeTemplateModal,
    saveTemplate,
    templateSubmitting: createTemplate.isPending || updateTemplate.isPending,
    // modelos de evolução
    evolutionModalOpen,
    editingEvolution,
    openEvolutionEditor,
    closeEvolutionModal,
    saveEvolution,
    evolutionSubmitting: createEvolution.isPending || updateEvolution.isPending,
    // emissão
    generateModalOpen,
    setGenerateModalOpen,
    createDocument,
    generateSubmitting: createGenerated.isPending || generatedAction.isPending,
    downloadDocument,
    // prévias
    preview,
    previewLoading,
    showTemplatePreview,
    closePreview: () => setPreview(null),
    selectedDocument,
    showDocumentDetail,
    closeDocumentDetail: () => setSelectedDocument(null),
  };
}

export type DocumentsWorkspaceController = ReturnType<typeof useDocumentsWorkspace>;
