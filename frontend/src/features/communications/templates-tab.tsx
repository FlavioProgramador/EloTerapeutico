"use client";

import { useMemo, useState } from "react";
import { Copy, FileText, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { fieldSelectClass } from "@/lib/form-styles";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";
import { communicationChannelLabel } from "./communications.utils";
import { channelIcon } from "./communications-ui";
import {
  TEMPLATE_CATEGORY_LABEL,
  filterTemplates,
  splitTemplate,
  TEMPLATE_VARIABLES,
  type TemplateFilters,
} from "./template-variables";
import { TemplateEditor } from "./template-editor";
import {
  useCommunicationTemplates,
  useDuplicateCommunicationTemplate,
  useToggleCommunicationTemplate,
} from "./use-communications";
import type { CommunicationTemplate } from "./types";

function HighlightedText({ text }: { text: string }) {
  return (
    <>
      {splitTemplate(text).map((part, index) =>
        part.kind === "text" ? (
          <span key={index}>{part.value}</span>
        ) : (
          <mark
            key={index}
            title={`{{${part.name}}}`}
            className={cn(
              "rounded px-1 py-px font-medium",
              part.known ? "bg-primary-soft text-foreground" : "bg-danger-soft text-danger",
            )}
          >
            {part.known ? TEMPLATE_VARIABLES[part.name].label : part.name}
          </mark>
        ),
      )}
    </>
  );
}

export function TemplatesTab() {
  const templates = useCommunicationTemplates();
  const duplicate = useDuplicateCommunicationTemplate();
  const toggle = useToggleCommunicationTemplate();
  const [filters, setFilters] = useState<TemplateFilters>({ search: "", channel: "", category: "", status: "" });
  const [editing, setEditing] = useState<CommunicationTemplate | "new" | null>(null);

  const visible = useMemo(() => filterTemplates(templates.data ?? [], filters), [templates.data, filters]);
  const categories = useMemo(
    () => Array.from(new Set((templates.data ?? []).map((item) => item.category))),
    [templates.data],
  );
  const hasFilters = Boolean(filters.search || filters.channel || filters.category || filters.status);

  async function onDuplicate(template: CommunicationTemplate) {
    try {
      const copy = await duplicate.mutateAsync(template.id);
      toast.success("Cópia criada. Ajuste o texto como preferir.");
      setEditing(copy);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível duplicar o modelo."));
    }
  }

  async function onToggle(template: CommunicationTemplate) {
    try {
      await toggle.mutateAsync({ id: template.id, active: !template.is_active });
      toast.success(template.is_active ? "Modelo desativado." : "Modelo ativado.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível alterar o modelo."));
    }
  }

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border bg-card p-3">
        <SearchField value={filters.search} onChange={(search) => setFilters((f) => ({ ...f, search }))} placeholder="Buscar por nome ou texto" />
        <select aria-label="Filtrar por canal" className={cn(fieldSelectClass, "w-auto min-w-40")} value={filters.channel} onChange={(e) => setFilters((f) => ({ ...f, channel: e.target.value }))}>
          <option value="">Todos os canais</option>
          {Object.entries(communicationChannelLabel).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select aria-label="Filtrar por categoria" className={cn(fieldSelectClass, "w-auto min-w-48")} value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}>
          <option value="">Todas as categorias</option>
          {categories.map((value) => (
            <option key={value} value={value}>{TEMPLATE_CATEGORY_LABEL[value] ?? value}</option>
          ))}
        </select>
        <select aria-label="Filtrar por situação" className={cn(fieldSelectClass, "w-auto min-w-36")} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as TemplateFilters["status"] }))}>
          <option value="">Ativos e inativos</option>
          <option value="active">Só ativos</option>
          <option value="inactive">Só inativos</option>
        </select>
        <Button className="ml-auto" onClick={() => setEditing("new")} leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>
          Novo modelo
        </Button>
      </div>

      {templates.isLoading && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Carregando modelos">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="h-56 animate-pulse rounded-2xl bg-secondary" />
          ))}
        </div>
      )}

      {templates.isError && (
        <div role="alert" className="rounded-2xl border border-danger/20 bg-danger-soft p-5 text-sm text-danger">
          Não foi possível carregar os modelos.{" "}
          <button type="button" onClick={() => templates.refetch()} className="font-medium underline underline-offset-2">Tentar de novo</button>
        </div>
      )}

      {templates.isSuccess && visible.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <FileText className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-[15px] font-medium">{hasFilters ? "Nenhum modelo com esses filtros" : "Nenhum modelo ainda"}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {hasFilters ? "Ajuste a busca ou limpe os filtros." : "Crie um modelo para reaproveitar mensagens em envios e automações."}
          </p>
          {hasFilters && (
            <Button variant="outline" className="mt-4" onClick={() => setFilters({ search: "", channel: "", category: "", status: "" })}>Limpar filtros</Button>
          )}
        </div>
      )}

      {visible.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">
            {visible.length} {visible.length === 1 ? "modelo" : "modelos"}. Os modelos do Elo não podem ser alterados: duplique para personalizar.
          </p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((template) => {
              const Icon = channelIcon(template.channel);
              return (
                <article key={template.id} className={cn("flex flex-col rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]", !template.is_active && "opacity-70")}>
                  <div className="flex-1 p-5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5">
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {communicationChannelLabel[template.channel]}
                      </span>
                      <span className="rounded-full bg-secondary px-2 py-0.5">{TEMPLATE_CATEGORY_LABEL[template.category] ?? template.category}</span>
                      <span className={cn("ml-auto rounded-full px-2 py-0.5", template.is_active ? "bg-success-soft text-success" : "bg-secondary")}>
                        {template.is_active ? "Ativo" : "Inativo"}
                      </span>
                    </div>
                    <h2 className="mt-3 text-[15px] font-medium">{template.name}</h2>
                    <p className="text-xs text-muted-foreground">
                      {template.is_system_template ? "Modelo do Elo" : "Personalizado"}
                      {template.active_automation_count > 0 && ` · usado em ${template.active_automation_count} automação(ões) ativa(s)`}
                    </p>
                    {template.subject_template && (
                      <p className="mt-3 text-[13px] font-medium"><HighlightedText text={template.subject_template} /></p>
                    )}
                    <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-[13px] leading-6 text-muted-foreground">
                      <HighlightedText text={template.body_template} />
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-border p-3">
                    {template.can_edit && (
                      <Button size="sm" variant="outline" onClick={() => setEditing(template)} leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}>Editar</Button>
                    )}
                    <Button size="sm" variant="outline" disabled={duplicate.isPending} onClick={() => onDuplicate(template)} leftIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}>Duplicar</Button>
                    {template.can_edit && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={template.is_active}
                        aria-label={`${template.is_active ? "Desativar" : "Ativar"} ${template.name}`}
                        disabled={toggle.isPending}
                        onClick={() => onToggle(template)}
                        className="ml-auto inline-flex items-center gap-2 text-xs text-muted-foreground disabled:opacity-60"
                      >
                        {template.is_active ? "Ativo" : "Inativo"}
                        <span aria-hidden="true" className={cn("relative h-[22px] w-[38px] rounded-full transition-colors", template.is_active ? "bg-success" : "bg-border-strong")}>
                          <span className={cn("absolute top-[3px] size-4 rounded-full bg-white shadow transition-[left]", template.is_active ? "left-[19px]" : "left-[3px]")} />
                        </span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {editing && <TemplateEditor template={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
