"use client";

import { DragEvent, useEffect, useMemo, useRef, useState, useId } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FilePenLine,
  FilePlus2,
  FileText,
  FileType2,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Search,
  UploadCloud,
  X,
} from "lucide-react";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { recordWorkspaceService } from "../services/record-workspace.service";
import type { ClinicalDocument } from "../types";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";

interface Props {
  patientId?: number;
  documents: ClinicalDocument[];
  loading: boolean;
  uploading: boolean;
  updating: boolean;
  onUpload: (data: FormData) => Promise<void>;
  onUpdate: (id: number, payload: Partial<ClinicalDocument>) => Promise<void>;
  onArchive: (id: number) => Promise<void>;
}

const categories = [
  ["all", "Todas as categorias"],
  ["consent", "Termo de consentimento"],
  ["report", "Relatório"],
  ["referral", "Encaminhamento"],
  ["certificate", "Atestado"],
  ["assessment", "Avaliação"],
  ["scale", "Escala ou teste"],
  ["patient_file", "Documento do paciente"],
  ["other", "Outro"],
] as const;

function fileIcon(contentType: string) {
  if (contentType.startsWith("image/")) return FileImage;
  if (contentType.includes("wordprocessingml")) return FileType2;
  return FileText;
}

function formatSize(size: number) {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${(size / 1024).toFixed(1)} KB`;
}

export function DocumentsTab({
  patientId,
  documents,
  loading,
  uploading,
  updating,
  onUpload,
  onUpdate,
  onArchive,
}: Props) {
  const confirm = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingDocument, setEditingDocument] =
    useState<ClinicalDocument | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const baseId = useId();
  const uploadCategoryId = `${baseId}-upload-category`;
  const uploadDescriptionId = `${baseId}-upload-description`;
  const editCategoryId = `${baseId}-edit-category`;
  const editDescriptionId = `${baseId}-edit-description`;
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [category, setCategory] = useState("other");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [editCategory, setEditCategory] = useState("other");
  const [editDescription, setEditDescription] = useState("");
  const pageSize = 6;

  useEffect(() => {
    if (
      selectedId &&
      !documents.some((document) => document.id === selectedId)
    ) {
      setSelectedId(null);
    }
  }, [documents, selectedId]);

  const filteredDocuments = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return documents.filter((document) => {
      const matchesSearch =
        !term ||
        document.original_name.toLocaleLowerCase("pt-BR").includes(term) ||
        document.description.toLocaleLowerCase("pt-BR").includes(term);
      const matchesCategory =
        categoryFilter === "all" || document.category === categoryFilter;
      return matchesSearch && matchesCategory;
    });
  }, [categoryFilter, documents, search]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredDocuments.length / pageSize),
  );
  const pageDocuments = filteredDocuments.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );
  const selectedDocument =
    documents.find((document) => document.id === selectedId) ?? null;

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, search]);

  const validateFiles = (selected: File[]) => {
    const allowedExtensions = ["pdf", "jpg", "jpeg", "png", "txt", "docx"];
    const valid = selected.filter((file) => {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!allowedExtensions.includes(extension)) {
        toast.error(`${file.name}: tipo de arquivo não permitido.`, {
          description: "Envie PDF, JPG, PNG, TXT ou DOCX.",
        });
        return false;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name}: o arquivo passa de 10 MB.`);
        return false;
      }
      return true;
    });
    setFiles(valid);
  };

  const upload = async () => {
    if (files.length === 0) return;
    for (const file of files) {
      const data = new FormData();
      data.append("file", file);
      data.append("category", category);
      data.append("description", description);
      await onUpload(data);
    }
    setFiles([]);
    setDescription("");
    setUploadOpen(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    validateFiles(Array.from(event.dataTransfer.files));
  };

  const openMetadataEditor = (document: ClinicalDocument) => {
    setEditingDocument(document);
    setEditCategory(document.category);
    setEditDescription(document.description);
  };

  const saveMetadata = async () => {
    if (!editingDocument) return;
    await onUpdate(editingDocument.id, {
      category: editCategory,
      description: editDescription,
    });
    setEditingDocument(null);
  };

  if (loading) {
    return (
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="h-[34rem] animate-pulse rounded-xl bg-secondary" />
        <div className="h-[34rem] animate-pulse rounded-xl bg-secondary" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-foreground">
            Documentos clínicos
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {documents.length} documento(s) protegido(s) no prontuário.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => setUploadOpen(true)}
            leftIcon={<Paperclip className="h-4 w-4" />}
            className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400"
          >
            Anexar documento
          </Button>
          <Link
            href={
              patientId
                ? `/dashboard/documentos?tab=generated&patient=${patientId}`
                : "/dashboard/documentos?tab=generated"
            }
            className="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition hover:bg-muted"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            Gerar documento
          </Link>
        </div>
      </div>

      <div className={cn("grid items-start gap-4", selectedDocument ? "xl:grid-cols-[minmax(0,1fr)_17rem]" : "grid-cols-1")}>
        <section className="overflow-hidden rounded-xl border border-border/50 bg-card shadow-sm">
          <div className="flex flex-col gap-2 border-b border-border/50 p-3 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Buscar documentos</span>
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar documentos..."
                className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-xs text-foreground outline-none focus:border-emerald-400/50"
              />
            </label>
            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground sm:w-52"
              aria-label="Filtrar por categoria"
            >
              {categories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {documents.length === 0 ? (
            <div className="relative flex flex-col items-center justify-center px-6 py-20 text-center">
              <FileText className="relative z-10 mx-auto h-8 w-8 text-emerald-400" />
              <h4 className="relative z-10 mt-5 text-sm font-bold text-foreground">
                Nenhum documento anexado
              </h4>
              <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-muted-foreground">
                Anexe termos, relatórios, avaliações e outros arquivos clínicos.
              </p>
              <Button
                size="sm"
                className="mt-4"
                onClick={() => setUploadOpen(true)}
              >
                Anexar primeiro documento
              </Button>
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="relative flex flex-col items-center justify-center px-6 py-20 text-center">
              <Search className="relative z-10 mx-auto h-8 w-8 text-muted-foreground/60" />
              <p className="relative z-10 mt-4 text-xs font-semibold text-foreground">
                Nenhum documento encontrado
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCategoryFilter("all");
                }}
                className="mt-2 text-xs font-semibold text-emerald-300 hover:underline"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {pageDocuments.map((document) => {
                  const Icon = fileIcon(document.content_type);
                  const selected = document.id === selectedId;
                  
                  return (
                    <div
                      key={document.id}
                      onClick={() => setSelectedId(document.id)}
                      className={cn(
                        "group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/40 bg-card p-4 transition-all duration-300",
                        selected 
                          ? "border-primary/50 shadow-md ring-1 ring-primary/20" 
                          : "hover:border-primary/20 hover:shadow-sm"
                      )}
                    >
                      {/* Decorative Background */}
                      {selected && (
                        <div className="absolute inset-0 bg-primary/5" />
                      )}
                      
                      <div className="relative z-10 flex items-start justify-between gap-3">
                        <div className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
                          selected ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary"
                        )}>
                          <Icon className="h-5 w-5" />
                        </div>
                        
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              recordWorkspaceService.downloadDocument(document);
                            }}
                            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-info/10 hover:text-info"
                            aria-label="Baixar"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openMetadataEditor(document);
                            }}
                            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-amber-500/10 hover:text-amber-500"
                            aria-label="Editar"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="relative z-10 mt-4 flex flex-col gap-1">
                        <h3 className="line-clamp-1 text-sm font-semibold text-foreground" title={document.original_name}>
                          {document.original_name}
                        </h3>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span>{formatSize(document.size_bytes)}</span>
                          <span className="h-1 w-1 rounded-full bg-border" />
                          <span>{new Date(document.created_at).toLocaleDateString("pt-BR")}</span>
                        </div>
                      </div>

                      <div className="relative z-10 mt-4 flex items-center justify-between">
                        <span className="rounded-md bg-secondary/50 px-2.5 py-1 text-xs font-medium text-foreground">
                          {document.category_display}
                        </span>
                        {document.status_display && (
                          <span className="text-xs font-semibold text-emerald-500">
                            {document.status_display}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Mostrando {(page - 1) * pageSize + 1} a{" "}
                  {Math.min(page * pageSize, filteredDocuments.length)} de{" "}
                  {filteredDocuments.length} documento(s)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={page === 1}
                    onClick={() =>
                      setPage((current) => Math.max(1, current - 1))
                    }
                    className="grid h-7 w-7 place-items-center rounded-md border border-border disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="grid h-7 min-w-7 place-items-center rounded-md border border-emerald-400/30 bg-emerald-500/10 px-2 font-bold text-emerald-300">
                    {page}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() =>
                      setPage((current) => Math.min(totalPages, current + 1))
                    }
                    className="grid h-7 w-7 place-items-center rounded-md border border-border disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                    aria-label="Próxima página"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </footer>
            </>
          )}
        </section>

        {selectedDocument && (
          <aside className="rounded-xl border border-border/50 bg-card shadow-sm xl:sticky xl:top-4 relative overflow-hidden">
            <div className="relative z-10">
              <header className="border-b border-border/50 p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-secondary text-muted-foreground">
                    <FileText className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="break-words text-xs font-bold text-foreground">
                      {selectedDocument.original_name}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatSize(selectedDocument.size_bytes)}
                    </p>
                  </div>
                </div>
              </header>

              <dl className="space-y-3 p-4 text-xs">
                <div>
                  <dt className="text-muted-foreground">Categoria</dt>
                  <dd className="mt-1 font-semibold text-foreground">
                    {selectedDocument.category_display}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Status</dt>
                  <dd className="mt-1 text-emerald-300">
                    {selectedDocument.status_display ?? "Disponível"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Data do documento</dt>
                  <dd className="mt-1 font-semibold text-foreground">
                    {new Date(selectedDocument.created_at).toLocaleDateString(
                      "pt-BR",
                    )}
                  </dd>
                </div>
                {selectedDocument.uploaded_by_name && (
                  <div>
                    <dt className="text-muted-foreground">Criado por</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {selectedDocument.uploaded_by_name}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground">Versão</dt>
                  <dd className="mt-1 font-semibold text-foreground">
                    {selectedDocument.version}
                  </dd>
                </div>
                {selectedDocument.evolution_date && (
                  <div>
                    <dt className="text-muted-foreground">
                      Evolução vinculada
                    </dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {new Date(
                        `${selectedDocument.evolution_date}T12:00:00`,
                      ).toLocaleDateString("pt-BR")}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground">Descrição</dt>
                  <dd className="mt-1 leading-4 text-foreground">
                    {selectedDocument.description || "Sem descrição adicional."}
                  </dd>
                </div>
              </dl>

              <div className="grid gap-2 border-t border-border p-4">
                <Button
                  size="sm"
                  onClick={() =>
                    recordWorkspaceService.downloadDocument(selectedDocument)
                  }
                  leftIcon={<Eye className="h-3.5 w-3.5" />}
                  className="w-full text-xs"
                >
                  Visualizar ou baixar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openMetadataEditor(selectedDocument)}
                  leftIcon={<FilePenLine className="h-3.5 w-3.5" />}
                >
                  Editar detalhes
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (
                      await confirm({
                        title: "Arquivar este documento?",
                        description: "Ele sai da lista de documentos do paciente.",
                        confirmLabel: "Arquivar",
                        tone: "danger",
                      })
                    ) {
                      onArchive(selectedDocument.id);
                    }
                  }}
                  leftIcon={<Archive className="h-3.5 w-3.5" />}
                  className="text-amber-600 hover:bg-amber-500/10 dark:text-amber-400"
                >
                  Arquivar
                </Button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <Modal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Anexar documento"
        description="Os arquivos são validados e permanecem acessíveis somente por rotas autenticadas."
        className="max-w-xl"
      >
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "rounded-xl border border-dashed p-7 text-center transition",
            dragging
              ? "border-emerald-400 bg-emerald-500/10"
              : "border-emerald-400/30 bg-emerald-500/5",
          )}
        >
          <UploadCloud className="mx-auto h-7 w-7 text-emerald-300" />
          <p className="mt-3 text-xs font-semibold text-foreground">
            Arraste arquivos ou clique para selecionar
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            PDF, JPG, PNG, TXT ou DOCX com até 10 MB por arquivo.
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.txt,.docx"
            className="sr-only"
            onChange={(event) =>
              validateFiles(Array.from(event.target.files ?? []))
            }
          />
          <Button
            size="sm"
            variant="outline"
            className="mt-4"
            onClick={() => inputRef.current?.click()}
          >
            Selecionar arquivos
          </Button>
        </div>

        {files.length > 0 && (
          <div className="mt-3 space-y-2">
            {files.map((file) => (
              <div
                key={`${file.name}-${file.size}`}
                className="flex items-center gap-3 rounded-lg border border-border p-3"
              >
                <FileText className="h-4 w-4 text-emerald-300" />
                <div className="min-w-0 flex-1">
                  <strong className="block truncate text-xs text-foreground">
                    {file.name}
                  </strong>
                  <small className="text-xs text-muted-foreground">
                    {formatSize(file.size)}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFiles((current) =>
                      current.filter((item) => item !== file),
                    )
                  }
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                  aria-label={`Remover ${file.name}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={uploadCategoryId} className="text-xs font-semibold text-muted-foreground block">
              Categoria
            </label>
            <select
              id={uploadCategoryId}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            >
              {categories.slice(1).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={uploadDescriptionId} className="text-xs font-semibold text-muted-foreground block">
              Descrição
            </label>
            <input
              id={uploadDescriptionId}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Descrição opcional"
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="ghost" onClick={() => setUploadOpen(false)}>
            Cancelar
          </Button>
          <Button
            isLoading={uploading}
            disabled={files.length === 0}
            onClick={upload}
            className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400"
          >
            Anexar {files.length > 1 ? `${files.length} arquivos` : "arquivo"}
          </Button>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(editingDocument)}
        onClose={() => setEditingDocument(null)}
        title="Editar detalhes do documento"
        description="Atualize apenas os metadados. O arquivo original permanece preservado."
        className="max-w-lg"
      >
        <div className="space-y-4">
          <div className="space-y-1">
            <label htmlFor={editCategoryId} className="text-xs font-semibold text-muted-foreground block">
              Categoria
            </label>
            <select
              id={editCategoryId}
              value={editCategory}
              onChange={(event) => setEditCategory(event.target.value)}
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            >
              {categories.slice(1).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={editDescriptionId} className="text-xs font-semibold text-muted-foreground block">
              Descrição
            </label>
            <textarea
              id={editDescriptionId}
              rows={4}
              value={editDescription}
              onChange={(event) => setEditDescription(event.target.value)}
              className="w-full rounded-md border border-border bg-background p-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="ghost" onClick={() => setEditingDocument(null)}>
            Cancelar
          </Button>
          <Button
            isLoading={updating}
            onClick={saveMetadata}
            className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400"
          >
            Salvar alterações
          </Button>
        </div>
      </Modal>
    </div>
  );
}
