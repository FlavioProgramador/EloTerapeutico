"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  FileText,
  Library,
  Plus,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Modal } from "@/components/ui/modal";
import { useOrganization } from "@/contexts/organization";
import { can } from "@/features/organizations/capabilities";
import { usePatients } from "@/features/patients/hooks/use-patients";
import { extractApiError, formatDate } from "@/lib/utils";
import { documentsService } from "../services/documents.service";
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
} from "../hooks/use-documents";
import type {
  DocumentTemplate,
  DocumentTemplatePayload,
  EvolutionTemplate,
  EvolutionTemplatePayload,
  GeneratedDocument,
} from "../types";
import {
  DocumentTemplateModal,
  EvolutionTemplateModal,
} from "./document-template-modal";
import { GenerateDocumentModal } from "./generate-document-modal";
import {
  EMPTY_GENERATED_FILTERS,
  GeneratedFilters,
  type GeneratedFilterValues,
  hasGeneratedFilters,
} from "./generated-filters";
import { BATCH_LIMIT, BulkSendBar, ExpiredLinksNotice, isSendable } from "./bulk-send";
import { useAppointment } from "@/features/agenda/hooks/use-agenda";
import { sessionLabel } from "../session-document";
import { DeliveryState, SendToPatientMenu } from "./send-to-patient-menu";
import { LIA_DRAFT_PARAM, LIA_DRAFT_VALUE, liaTemplateDraft } from "../lia-template-draft";
import { useConfirm } from "@/components/ui/confirm-dialog";

type Tab = "templates" | "generated" | "evolution";

const fieldClass =
  "h-10 rounded-full border border-border bg-card px-4 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-4 focus:ring-brand/15";

const tabs: Array<{ value: Tab; label: string; icon: typeof FileText }> = [
  { value: "templates", label: "Modelos", icon: Library },
  { value: "generated", label: "Emitidos", icon: FileText },
  { value: "evolution", label: "Modelos de evolução", icon: ClipboardList },
];

function StatusBadge({ status, label }: { status: string; label: string }) {
  const styles: Record<string, string> = {
    active: "border-success/20 bg-success/10 text-success",
    completed: "border-success/20 bg-success/10 text-success",
    draft: "border-warning/20 bg-warning/10 text-warning",
    processing: "border-primary/20 bg-primary/10 text-primary",
    failed: "border-destructive/20 bg-destructive/10 text-destructive",
    cancelled: "border-border bg-secondary text-muted-foreground",
    inactive: "border-border bg-secondary text-muted-foreground",
    archived: "border-border bg-secondary text-muted-foreground",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold ${styles[status] ?? styles.inactive}`}
    >
      {label}
    </span>
  );
}

function LoadingState() {
  return (
    <div
      role="status"
      className="space-y-3 rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] p-4"
    >
      {[1, 2, 3].map((item) => (
        <div
          key={item}
          className="h-14 animate-pulse rounded-lg bg-secondary"
        />
      ))}
    </div>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-danger/20 bg-danger/5 px-6 py-12 text-center">
      <XCircle className="mx-auto h-8 w-8 text-danger" />
      <h3 className="mt-3 text-sm font-bold text-foreground">
        Não foi possível carregar os dados
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Verifique a conexão e tente novamente.
      </p>
      <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}>
        Tentar novamente
      </Button>
    </div>
  );
}

function EmptyState({
  title,
  description,
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
  icon: Icon = FileText,
}: {
  title: string;
  description: string;
  primaryLabel: string;
  secondaryLabel?: string;
  onPrimary: () => void;
  onSecondary?: () => void;
  icon?: typeof FileText;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] px-6 py-14 text-center">
      <span className="mx-auto grid h-[52px] w-[52px] place-items-center rounded-2xl border border-border bg-secondary text-muted-foreground">
        <Icon className="h-[22px] w-[22px]" />
      </span>
      <h3 className="mt-4 text-[15px] font-medium text-foreground">{title}</h3>
      <p className="mx-auto mt-1 max-w-[44ch] text-[13.5px] leading-relaxed text-muted-foreground">
        {description}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {secondaryLabel && onSecondary && (
          <Button variant="outline" size="sm" onClick={onSecondary}>
            {secondaryLabel}
          </Button>
        )}
        <Button
          size="sm"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={onPrimary}
        >
          {primaryLabel}
        </Button>
      </div>
    </div>
  );
}

const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2";

export function DocumentsWorkspace() {
  const confirm = useConfirm();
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
  const requestedTab = (searchParams.get("tab") as Tab) || "templates";
  const tab: Tab = requestedTab === "generated" && !seesIssued ? "templates" : requestedTab;
  const libraryOpen = searchParams.get("library") === "true";
  const initialPatientId =
    Number(searchParams.get("patient") || 0) || undefined;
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
  const [generateModalOpen, setGenerateModalOpen] = useState(
    Boolean(initialPatientId),
  );
  const [editingTemplate, setEditingTemplate] =
    useState<DocumentTemplate | null>(null);
  const [editingEvolution, setEditingEvolution] =
    useState<EvolutionTemplate | null>(null);
  const [preview, setPreview] = useState<{
    title: string;
    header_html: string;
    content_html: string;
    footer_html: string;
  } | null>(null);
  const [selectedDocument, setSelectedDocument] =
    useState<GeneratedDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const commonFilters = useMemo(
    () => ({
      search: search || undefined,
      status: statusFilter || undefined,
      document_type: typeFilter || undefined,
      specialty: specialtyFilter || undefined,
      page,
      page_size: 20,
    }),
    [page, search, specialtyFilter, statusFilter, typeFilter],
  );

  const templatesQuery = useDocumentTemplates(commonFilters);
  const libraryQuery = useDocumentLibrary(commonFilters);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const generatedQuery = useGeneratedDocuments({
    search: search || undefined,
    status: statusFilter || undefined,
    document_type: typeFilter || undefined,
    patient: issuedFilters.patient,
    delivery: issuedFilters.delivery || undefined,
    date_from: issuedRangeValid ? issuedFilters.dateFrom || undefined : undefined,
    date_to: issuedRangeValid ? issuedFilters.dateTo || undefined : undefined,
    page,
    page_size: 20,
  }, seesIssued);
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
  const placeholdersQuery = usePlaceholders();
  const patientsQuery = usePatients({ status: "active", page_size: 100 });
  const activeTemplatesQuery = useDocumentTemplates({
    status: "active",
    page_size: 100,
  });

  const createTemplate = useCreateDocumentTemplate();
  const updateTemplate = useUpdateDocumentTemplate();
  const templateAction = useTemplateAction();
  const importLibrary = useImportLibraryTemplate();
  const createGenerated = useCreateGeneratedDocument();
  const generatedAction = useGeneratedDocumentAction();
  const createEvolution = useCreateEvolutionTemplate();
  const updateEvolution = useUpdateEvolutionTemplate();
  const evolutionAction = useEvolutionTemplateAction();

  const navigate = (nextTab: Tab, options?: { library?: boolean }) => {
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

  const openTemplateEditor = async (template?: DocumentTemplate) => {
    if (!template) {
      setEditingTemplate(null);
      setTemplateModalOpen(true);
      return;
    }
    try {
      const complete = template.content
        ? template
        : await documentsService.getTemplate(template.public_id);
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
      await updateTemplate.mutateAsync({
        publicId: editingTemplate.public_id,
        payload,
      });
    } else {
      await createTemplate.mutateAsync(payload);
    }
    closeTemplateModal();
  };

  const saveEvolution = async (payload: EvolutionTemplatePayload) => {
    if (editingEvolution) {
      await updateEvolution.mutateAsync({ id: editingEvolution.id, payload });
    } else {
      await createEvolution.mutateAsync(payload);
    }
    setEvolutionModalOpen(false);
    setEditingEvolution(null);
  };

  const showTemplatePreview = async (
    template: DocumentTemplate,
    library = false,
  ) => {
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

  const createDocument = async (
    payload: {
      template_public_id: string;
      patient_id: number;
      title?: string;
      local_emissao?: string;
      appointment_id?: number;
    },
    generateNow: boolean,
  ) => {
    const created = await createGenerated.mutateAsync(payload);
    if (generateNow) {
      await generatedAction.mutateAsync({
        publicId: created.public_id,
        action: "generate",
      });
    }
    setGenerateModalOpen(false);
    navigate("generated");
    return created as GeneratedDocument;
  };

  const totalPages = (count: number) => Math.max(1, Math.ceil(count / 20));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documentos"
        description="Modelos e documentos emitidos para pacientes: declarações, relatórios e encaminhamentos."
      />

      <SegmentedTabs
        ariaLabel="Seções de documentos"
        value={libraryOpen ? ("library" as Tab) : tab}
        onChange={(value) => navigate(value)}
        items={tabs.filter((item) => seesIssued || item.value !== "generated").map((item) => ({ id: item.value, label: item.label, icon: item.icon }))}
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => updateSearch(event.target.value)}
            placeholder="Buscar por nome, paciente ou número"
            className={`${fieldClass} w-full pl-10 ${focusRingClass}`}
            aria-label="Buscar documentos"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            className={`${fieldClass} ${focusRingClass}`}
            value={typeFilter}
            onChange={(event) => {
              setTypeFilter(event.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por tipo"
          >
            <option value="">Todos os tipos</option>
            <option value="declaration">Declaração</option>
            <option value="report">Relatório</option>
            <option value="referral">Encaminhamento</option>
            <option value="certificate">Atestado</option>
            <option value="consent">Consentimento</option>
          </select>
          <select
            className={`${fieldClass} ${focusRingClass}`}
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por status"
          >
            <option value="">Todos os status</option>
            <option value="active">Ativo</option>
            <option value="inactive">Inativo</option>
            <option value="draft">Rascunho</option>
            <option value="processing">Processando</option>
            <option value="completed">Concluído</option>
            <option value="failed">Falhou</option>
            <option value="archived">Arquivado</option>
          </select>
          {(tab === "templates" || tab === "evolution" || libraryOpen) && (
            <input
              className={`${fieldClass} w-40 ${focusRingClass}`}
              value={specialtyFilter}
              onChange={(event) => {
                setSpecialtyFilter(event.target.value);
                setPage(1);
              }}
              placeholder="Especialidade"
              aria-label="Filtrar por especialidade"
            />
          )}
        </div>
      </div>

      {tab === "generated" && !libraryOpen && (
        <div className="-mt-3">
          <GeneratedFilters
            patients={patientsQuery.data?.results ?? []}
            values={issuedFilters}
            fieldClass={`${fieldClass} ${focusRingClass}`}
            onChange={(next) => {
              setIssuedFilters(next);
              setPage(1);
            }}
          />
        </div>
      )}
      {tab === "generated" && !libraryOpen && canSend && (
        <ExpiredLinksNotice
          onShow={() => {
            setIssuedFilters({ ...issuedFilters, delivery: "expired" });
            setPage(1);
          }}
        />
      )}
      {tab === "generated" && !libraryOpen && canSend && (
        <BulkSendBar selected={selected} onClear={() => setSelectedIds([])} />
      )}

      {libraryOpen ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <button
                type="button"
                onClick={() => navigate("templates")}
                className={`mb-2 inline-flex items-center gap-1 rounded-md p-1 text-xs font-semibold text-muted-foreground hover:text-foreground ${focusRingClass}`}
              >
                <ChevronLeft className="h-4 w-4" /> Voltar aos modelos
              </button>
              <h2 className="text-[15px] font-medium text-foreground">
                Biblioteca de modelos
              </h2>
              <p className="text-xs text-muted-foreground">
                Modelos prontos para importar e personalizar sem alterar o
                original global.
              </p>
            </div>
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
              onPrimary={() => {
                setSearch("");
                setStatusFilter("");
                setTypeFilter("");
                setSpecialtyFilter("");
              }}
              icon={Search}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {libraryQuery.data?.results.map((template) => (
                <article
                  key={template.public_id}
                  className="rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] flex flex-col p-4 transition hover:-translate-y-0.5 hover:border-border-strong"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-medium text-foreground">
                        {template.name}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {template.description || template.content_preview}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-primary-soft px-2.5 py-0.5 text-xs text-primary">
                      {template.document_type_display}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                    {template.specialty && (
                      <span className="rounded-lg bg-secondary px-2 py-1">
                        {template.specialty}
                      </span>
                    )}
                    <span className="rounded-lg bg-secondary px-2 py-1">
                      {template.category}
                    </span>
                  </div>
                  <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
                    <Button
                      variant="ghost"
                      size="sm"
                      isLoading={previewLoading}
                      leftIcon={<Eye className="h-4 w-4" />}
                      onClick={() => showTemplatePreview(template, true)}
                    >
                      Visualizar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={importLibrary.isPending}
                      leftIcon={<Download className="h-4 w-4" />}
                      onClick={() => importLibrary.mutate(template.public_id)}
                    >
                      Importar
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : tab === "templates" ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-medium text-foreground">
                Templates de documentos
              </h2>
              <p className="text-xs text-muted-foreground">
                Crie modelos de declarações, relatórios e encaminhamentos para
                geração automática.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Library className="h-4 w-4" />}
                onClick={() => navigate("templates", { library: true })}
              >
                Biblioteca
              </Button>
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => openTemplateEditor()}
              >
                Novo template
              </Button>
            </div>
          </div>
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
              onSecondary={() => navigate("templates", { library: true })}
              onPrimary={() => openTemplateEditor()}
              icon={Library}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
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
                      <tr
                        key={template.public_id}
                        className="hover:bg-secondary/20"
                      >
                        <td className="px-4 py-3">
                          <strong className="block text-foreground">
                            {template.name}
                          </strong>
                          <span className="mt-1 block max-w-sm truncate text-xs text-muted-foreground">
                            {template.content_preview || template.description}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {template.category}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {template.specialty || "—"}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {formatDate(template.updated_at)}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {template.usage_count}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            status={template.status}
                            label={template.status_display}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => showTemplatePreview(template)}
                              className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                              aria-label={`Visualizar ${template.name}`}
                              data-hint="Visualizar"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openTemplateEditor(template)}
                              className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                              aria-label={`Editar ${template.name}`}
                              data-hint="Editar"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                templateAction.mutate({
                                  publicId: template.public_id,
                                  action: "duplicate",
                                })
                              }
                              className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                              aria-label={`Duplicar ${template.name}`}
                              data-hint="Duplicar"
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                templateAction.mutate({
                                  publicId: template.public_id,
                                  action:
                                    template.status === "active"
                                      ? "deactivate"
                                      : "activate",
                                })
                              }
                              className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                              data-hint={
                                template.status === "active" ? "Inativar" : "Ativar"
                              }
                              aria-label={
                                template.status === "active"
                                  ? "Inativar template"
                                  : "Ativar template"
                              }
                            >
                              {template.status === "active" ? (
                                <XCircle className="h-4 w-4" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (
                                  await confirm({
                                    title: "Arquivar este template?",
                                    description: `“${template.name}” deixa de aparecer na lista de templates.`,
                                    confirmLabel: "Arquivar",
                                    tone: "danger",
                                  })
                                ) {
                                  templateAction.mutate({
                                    publicId: template.public_id,
                                    action: "archive",
                                  });
                                }
                              }}
                              className={`rounded-md p-2 text-muted-foreground hover:bg-danger/10 hover:text-danger ${focusRingClass}`}
                              aria-label={`Arquivar ${template.name}`}
                              data-hint="Arquivar"
                            >
                              <Archive className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {(templatesQuery.data?.count ?? 0) > 20 && (
            <Pagination
              page={page}
              totalPages={totalPages(templatesQuery.data?.count ?? 0)}
              onChange={setPage}
            />
          )}
        </section>
      ) : tab === "generated" ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-medium text-foreground">
                Todos os documentos
              </h2>
              <p className="text-xs text-muted-foreground">
                Acompanhe rascunhos, PDFs concluídos, falhas e documentos
                arquivados.
              </p>
            </div>
            <Button
              size="sm"
              leftIcon={<FilePlus2 className="h-4 w-4" />}
              onClick={() => setGenerateModalOpen(true)}
            >
              Gerar documento
            </Button>
          </div>
          {generatedQuery.isLoading ? (
            <LoadingState />
          ) : generatedQuery.isError ? (
            <ErrorState onRetry={() => generatedQuery.refetch()} />
          ) : generatedQuery.data?.results.length === 0 &&
            (hasGeneratedFilters(issuedFilters) || search || statusFilter || typeFilter) ? (
            <EmptyState
              title="Nenhum documento com esses filtros"
              description="Mude o paciente, a situação ou o período, ou limpe os filtros para ver todos."
              primaryLabel="Limpar filtros"
              onPrimary={() => {
                setIssuedFilters(EMPTY_GENERATED_FILTERS);
                setStatusFilter("");
                setTypeFilter("");
                updateSearch("");
              }}
              icon={FileText}
            />
          ) : generatedQuery.data?.results.length === 0 ? (
            <EmptyState
              title="Nenhum documento gerado"
              description="Documentos emitidos pelos profissionais aparecerão aqui com histórico e status."
              primaryLabel="Gerar primeiro documento"
              onPrimary={() => setGenerateModalOpen(true)}
              icon={FileText}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[70rem] text-left text-xs">
                  <thead className="border-b border-border bg-secondary/30 text-xs font-medium text-muted-foreground">
                    <tr>
                      {canSend && (
                        <th className="w-10 py-3 pl-4">
                          <input
                            type="checkbox"
                            aria-label="Selecionar todos os documentos prontos desta página"
                            checked={allSelected}
                            disabled={!sendableIds.length}
                            onChange={() =>
                              setSelectedIds(allSelected ? [] : sendableIds.slice(0, BATCH_LIMIT))
                            }
                            className={`size-4 accent-primary ${focusRingClass}`}
                          />
                        </th>
                      )}
                      <th className="px-4 py-3">Documento</th>
                      <th className="px-4 py-3">Paciente</th>
                      <th className="px-4 py-3">Profissional</th>
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Emissão</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Com o paciente</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {generatedQuery.data?.results.map((document) => (
                      <tr
                        key={document.public_id}
                        className={`hover:bg-secondary/20 ${selected.includes(document.public_id) ? "bg-primary/5" : ""}`}
                      >
                        {canSend && (
                          <td className="w-10 py-3 pl-4">
                            {isSendable(document) && (
                              <input
                                type="checkbox"
                                aria-label={`Selecionar ${document.title}`}
                                checked={selected.includes(document.public_id)}
                                onChange={() => toggleSelected(document.public_id)}
                                className={`size-4 accent-primary ${focusRingClass}`}
                              />
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <strong className="block text-foreground">
                            {document.title}
                          </strong>
                          <span className="mt-1 block font-mono text-xs text-muted-foreground">
                            {document.document_number}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {document.patient_name}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {document.professional_name}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {document.document_type_display}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {formatDate(
                            document.generated_at || document.created_at,
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            status={document.status}
                            label={document.status_display}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <DeliveryState document={document} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => showDocumentDetail(document)}
                              className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                              aria-label={`Visualizar ${document.title}`}
                              data-hint="Visualizar"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {(document.status === "draft" ||
                              document.status === "failed") && (
                              <button
                                type="button"
                                onClick={() =>
                                  generatedAction.mutate({
                                    publicId: document.public_id,
                                    action: "generate",
                                  })
                                }
                                className={`rounded-md p-2 text-primary hover:bg-primary/10 ${focusRingClass}`}
                                aria-label={`Gerar PDF de ${document.title}`}
                                data-hint="Gerar PDF"
                              >
                                <RefreshCw className="h-4 w-4" />
                              </button>
                            )}
                            {document.status === "completed" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await documentsService.downloadGenerated(
                                      document.public_id,
                                      `${document.document_number}.pdf`,
                                    );
                                  } catch (error) {
                                    toast.error(extractApiError(error));
                                  }
                                }}
                                className={`rounded-md p-2 text-emerald-300 hover:bg-emerald-500/10 ${focusRingClass}`}
                                aria-label={`Baixar ${document.title}`}
                                data-hint="Baixar PDF"
                              >
                                <Download className="h-4 w-4" />
                              </button>
                            )}
                            {document.status === "completed" && canSend && (
                              <SendToPatientMenu document={document} />
                            )}
                            {document.status !== "archived" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  if (
                                    await confirm({
                                      title: "Arquivar este documento?",
                                      description: `“${document.title}” deixa de aparecer na lista de documentos.`,
                                      confirmLabel: "Arquivar",
                                      tone: "danger",
                                    })
                                  ) {
                                    generatedAction.mutate({
                                      publicId: document.public_id,
                                      action: "archive",
                                    });
                                  }
                                }}
                                className={`rounded-md p-2 text-muted-foreground hover:bg-danger/10 hover:text-danger ${focusRingClass}`}
                                aria-label={`Arquivar ${document.title}`}
                                data-hint="Arquivar"
                              >
                                <Archive className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {(generatedQuery.data?.count ?? 0) > 20 && (
            <Pagination
              page={page}
              totalPages={totalPages(generatedQuery.data?.count ?? 0)}
              onChange={setPage}
            />
          )}
        </section>
      ) : (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-medium text-foreground">
                Templates de evolução
              </h2>
              <p className="text-xs text-muted-foreground">
                Modelos privados para agilizar o preenchimento das evoluções do
                prontuário.
              </p>
            </div>
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditingEvolution(null);
                setEvolutionModalOpen(true);
              }}
            >
              Novo template
            </Button>
          </div>
          {evolutionQuery.isLoading ? (
            <LoadingState />
          ) : evolutionQuery.isError ? (
            <ErrorState onRetry={() => evolutionQuery.refetch()} />
          ) : evolutionQuery.data?.length === 0 ? (
            <EmptyState
              title="Nenhum template de evolução"
              description="Crie textos-base para inserir no editor clínico sem apagar conteúdo já digitado."
              primaryLabel="Criar template"
              onPrimary={() => setEvolutionModalOpen(true)}
              icon={ClipboardList}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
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
                    {evolutionQuery.data?.map((template) => {
                      const status = template.archived_at
                        ? "archived"
                        : template.is_active
                          ? "active"
                          : "inactive";
                      return (
                        <tr key={template.id} className="hover:bg-secondary/20">
                          <td className="px-4 py-3">
                            <strong className="text-foreground">
                              {template.name}
                            </strong>
                            {template.is_system && (
                              <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-[8px] font-bold text-primary">
                                SISTEMA
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {template.category || "—"}
                          </td>
                          <td className="max-w-sm truncate px-4 py-3 text-muted-foreground">
                            {template.content_preview}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {template.usage_count}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge
                              status={status}
                              label={
                                status === "active"
                                  ? "Ativo"
                                  : status === "archived"
                                    ? "Arquivado"
                                    : "Inativo"
                              }
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEvolution(template);
                                  setEvolutionModalOpen(true);
                                }}
                                disabled={template.is_system}
                                className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40 ${focusRingClass}`}
                                aria-label={`Editar ${template.name}`}
                                data-hint="Editar"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  evolutionAction.mutate({
                                    id: template.id,
                                    action: "duplicate",
                                  })
                                }
                                className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                                aria-label={`Duplicar ${template.name}`}
                                data-hint="Duplicar"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                              {!template.is_system && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    evolutionAction.mutate({
                                      id: template.id,
                                      action: template.is_active
                                        ? "deactivate"
                                        : "activate",
                                    })
                                  }
                                  className={`rounded-md p-2 text-muted-foreground hover:bg-secondary hover:text-foreground ${focusRingClass}`}
                                  data-hint={template.is_active ? "Inativar" : "Ativar"}
                                  aria-label={
                                    template.is_active ? "Inativar" : "Ativar"
                                  }
                                >
                                  {template.is_active ? (
                                    <XCircle className="h-4 w-4" />
                                  ) : (
                                    <CheckCircle2 className="h-4 w-4" />
                                  )}
                                </button>
                              )}
                              {!template.is_system && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (
                                      await confirm({
                                        title: "Arquivar este template?",
                                        description: `“${template.name}” deixa de aparecer na lista de templates.`,
                                        confirmLabel: "Arquivar",
                                        tone: "danger",
                                      })
                                    ) {
                                      evolutionAction.mutate({
                                        id: template.id,
                                        action: "archive",
                                      });
                                    }
                                  }}
                                  className={`rounded-md p-2 text-muted-foreground hover:bg-danger/10 hover:text-danger ${focusRingClass}`}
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
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      <DocumentTemplateModal
        open={templateModalOpen || Boolean(fromLia)}
        onClose={closeTemplateModal}
        initial={editingTemplate}
        draft={templateModalOpen ? null : fromLia?.value}
        placeholders={placeholdersQuery.data ?? []}
        submitting={createTemplate.isPending || updateTemplate.isPending}
        onSubmit={saveTemplate}
      />

      <EvolutionTemplateModal
        open={evolutionModalOpen}
        onClose={() => {
          setEvolutionModalOpen(false);
          setEditingEvolution(null);
        }}
        initial={editingEvolution}
        submitting={createEvolution.isPending || updateEvolution.isPending}
        onSubmit={saveEvolution}
      />

      <GenerateDocumentModal
        open={generateModalOpen}
        onClose={() => setGenerateModalOpen(false)}
        patients={patientsQuery.data?.results ?? []}
        templates={activeTemplatesQuery.data?.results ?? []}
        initialPatientId={initialPatientId}
        session={session}
        submitting={createGenerated.isPending || generatedAction.isPending}
        onCreate={createDocument}
      />

      <Modal
        isOpen={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview?.title ?? "Prévia"}
        description="Prévia com dados demonstrativos ou do paciente selecionado."
        className="max-w-3xl"
      >
        <article className="min-h-96 rounded-lg bg-white px-8 py-10 text-slate-900 shadow-inner">
          {preview?.header_html && (
            <header
              className="mb-6 border-b border-slate-200 pb-4 text-sm text-slate-600"
              dangerouslySetInnerHTML={{ __html: preview.header_html }}
            />
          )}
          <div
            className="space-y-3 text-sm leading-7"
            dangerouslySetInnerHTML={{ __html: preview?.content_html ?? "" }}
          />
          {preview?.footer_html && (
            <footer
              className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-500"
              dangerouslySetInnerHTML={{ __html: preview.footer_html }}
            />
          )}
        </article>
      </Modal>

      <Modal
        isOpen={Boolean(selectedDocument)}
        onClose={() => setSelectedDocument(null)}
        title={selectedDocument?.title ?? "Documento"}
        description={selectedDocument?.document_number}
        className="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-4 text-xs sm:grid-cols-3">
            <div>
              <span className="text-muted-foreground">Paciente</span>
              <strong className="mt-1 block text-foreground">
                {selectedDocument?.patient_name}
              </strong>
            </div>
            <div>
              <span className="text-muted-foreground">Profissional</span>
              <strong className="mt-1 block text-foreground">
                {selectedDocument?.professional_name}
              </strong>
            </div>
            <div>
              <span className="text-muted-foreground">Status</span>
              <div className="mt-1">
                {selectedDocument && (
                  <StatusBadge
                    status={selectedDocument.status}
                    label={selectedDocument.status_display}
                  />
                )}
              </div>
            </div>
          </div>
          {selectedDocument?.content ? (
            <article
              className="min-h-72 rounded-lg bg-white px-8 py-10 text-sm leading-7 text-slate-900"
              dangerouslySetInnerHTML={{ __html: selectedDocument.content }}
            />
          ) : (
            <p className="rounded-lg border border-border p-6 text-center text-xs text-muted-foreground">
              Abra novamente após a atualização da listagem para carregar os
              detalhes completos.
            </p>
          )}
          {selectedDocument?.failure_reason && (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
              {selectedDocument.failure_reason}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className={`grid h-9 w-9 place-items-center rounded-lg border border-border bg-card disabled:opacity-40 ${focusRingClass}`}
        aria-label="Página anterior"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span>
        Página {page} de {totalPages}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        className={`grid h-9 w-9 place-items-center rounded-lg border border-border bg-card disabled:opacity-40 ${focusRingClass}`}
        aria-label="Próxima página"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
