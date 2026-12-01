"use client";

import { useDeferredValue, useState } from "react";
import { ClipboardList, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { useOrganization } from "@/contexts/organization";
import { can } from "@/features/organizations/capabilities";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { FormBuilder, type BuilderStart } from "./components/form-builder";
import { type FormMenuAction, FormRow } from "./components/form-list";
import { FormPreviewModal } from "./components/form-preview-modal";
import { PickPatientModal } from "./components/pick-patient-modal";
import { TemplatePicker } from "./components/template-picker";
import { formsService } from "./forms.service";
import type { FormTemplate, TherapeuticForm } from "./types";
import { useFormAction, useForms } from "./use-forms";

type Status = "active" | "archived";

export function FormsPage() {
  const confirm = useConfirm();
  const { activeMembership, activeOrganization } = useOrganization();
  const canManage = Boolean(activeMembership) && can(activeMembership, "forms.manage");
  // Enviar gera resposta no prontuário: pede as duas permissões.
  const canSend = canManage && can(activeMembership, "records.view");
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const [status, setStatus] = useState<Status>("active");
  const [picking, setPicking] = useState(false);
  const [builder, setBuilder] = useState<BuilderStart | null>(null);
  const [preview, setPreview] = useState<TherapeuticForm | null>(null);
  const [sending, setSending] = useState<TherapeuticForm | null>(null);
  const forms = useForms({ search: term, status, page_size: 100 });
  const list = forms.data?.results ?? [];
  const actions = {
    duplicate: useFormAction("duplicate"),
    archive: useFormAction("archive"),
    restore: useFormAction("restore"),
    remove: useFormAction("remove"),
  };
  const clinicName = activeOrganization?.name;

  async function edit(form: TherapeuticForm) {
    try {
      // Sempre a versão do servidor: editar uma lista antiga apagaria perguntas de outra pessoa.
      const fresh = await formsService.get(form.id);
      setBuilder({
        id: fresh.id,
        initial: { name: fresh.name, description: fresh.description, category: fresh.category, fields: fresh.fields },
        answered: Boolean(form.answered_count),
      });
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível abrir o formulário."));
    }
  }

  function applyTemplate(template: FormTemplate) {
    setPicking(false);
    setBuilder({
      templateId: template.id,
      initial: { name: template.name, description: template.description, category: template.category, fields: template.fields_schema },
    });
  }

  async function run(form: TherapeuticForm, action: FormMenuAction) {
    if (action === "edit") return edit(form);
    if (action === "remove") {
      const used = Boolean(form.answered_count || form.waiting_count);
      const sure = await confirm({
        title: `Excluir ${form.name}?`,
        description: used
          ? "Como já foi enviado a pacientes, ele será arquivado, e as respostas continuam no prontuário."
          : "Se nunca foi enviado, some de vez. Se já tem envios, é arquivado e as respostas ficam no prontuário.",
        confirmLabel: "Excluir",
        tone: "danger",
      });
      if (!sure) return;
    }
    try {
      await actions[action].mutateAsync(form.id);
      toast.success({ duplicate: "Cópia criada.", archive: "Formulário arquivado.", restore: "Formulário restaurado.", remove: "Pronto." }[action]);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível concluir a ação."));
    }
  }

  const createButtons = (
    <>
      <Button variant="outline" leftIcon={<Sparkles className="size-4" />} onClick={() => setPicking(true)}>
        Usar modelo
      </Button>
      <Button leftIcon={<Plus className="size-4" />} onClick={() => setBuilder({})}>
        Novo formulário
      </Button>
    </>
  );

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Formulários"
        description="Anamneses e questionários que o paciente responde por um link."
        actions={canManage ? createButtons : undefined}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchField value={search} onChange={setSearch} placeholder="Buscar formulário" />
        <SegmentedTabs<Status>
          ariaLabel="Situação"
          variant="filter"
          size="sm"
          value={status}
          onChange={setStatus}
          items={[
            { id: "active", label: "Em uso" },
            { id: "archived", label: "Arquivados" },
          ]}
        />
      </div>
      {forms.isLoading ? (
        <div aria-busy="true" aria-label="Carregando formulários" className="h-56 animate-pulse rounded-2xl border border-border bg-card" />
      ) : forms.isError ? (
        <Card>
          <EmptyState
            icon={<ClipboardList />}
            title="Não foi possível carregar os formulários"
            description="Verifique sua conexão e tente de novo."
            action={
              <Button variant="outline" onClick={() => void forms.refetch()}>
                Tentar de novo
              </Button>
            }
          />
        </Card>
      ) : list.length ? (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {list.map((form) => (
            <FormRow
              key={form.id}
              form={form}
              canManage={canManage}
              canSend={canSend}
              onOpen={() => setPreview(form)}
              onSend={() => setSending(form)}
              onAction={(action) => void run(form, action)}
            />
          ))}
        </ul>
      ) : (
        <Card>
          {term ? (
            <EmptyState
              icon={<ClipboardList />}
              title="Nenhum formulário com essa busca"
              description="Tente outro nome ou limpe a busca."
              action={
                <Button variant="outline" onClick={() => setSearch("")}>
                  Limpar busca
                </Button>
              }
            />
          ) : status === "archived" ? (
            <EmptyState icon={<ClipboardList />} title="Nada arquivado" description="Os formulários que você arquivar aparecem aqui." />
          ) : (
            <EmptyState
              icon={<ClipboardList />}
              title="Nenhum formulário ainda"
              description="Comece por um modelo pronto: o paciente responde quase tudo tocando na tela."
              action={canManage ? createButtons : undefined}
            />
          )}
        </Card>
      )}
      {picking ? <TemplatePicker onClose={() => setPicking(false)} onUse={applyTemplate} /> : null}
      {builder ? <FormBuilder start={builder} clinicName={clinicName} onClose={() => setBuilder(null)} /> : null}
      {preview ? <FormPreviewModal form={preview} clinicName={clinicName} onClose={() => setPreview(null)} /> : null}
      {sending ? <PickPatientModal form={sending} onClose={() => setSending(null)} /> : null}
    </div>
  );
}
