"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Plus, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { buildSteps, estimateMinutes } from "@/features/communications/public/form-steps";
import { PublicForm } from "@/features/communications/public/public-form";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { CATEGORIES, copyOf, FIELD_TYPES, findProblem, move, newField, type Problem, previewFields, toEditor, toPayload } from "../form-model";
import type { FormCategory, FormField, FormFieldType, FormPayload } from "../types";
import { useCreateForm, useCreateFormFromTemplate, useUpdateForm } from "../use-forms";
import { FormFieldEditor } from "./form-field-editor";

export interface BuilderStart {
  id?: number;
  templateId?: number;
  initial?: Partial<FormPayload>;
  answered?: boolean;
}

/** A tela do paciente, de verdade: responde, avança e revisa, sem enviar nada. */
function PhonePreview({ name, description, clinicName, fields }: { name: string; description: string; clinicName?: string; fields: FormField[] }) {
  const [round, setRound] = useState(0);
  const visible = useMemo(() => previewFields(fields), [fields]);
  const steps = buildSteps(visible);
  const restart = () => setRound((value) => value + 1);
  return (
    <div className="grid justify-items-center gap-3">
      <p className="text-[13px] text-muted-foreground">
        {steps.length} {steps.length === 1 ? "pergunta" : "perguntas"}, cerca de {estimateMinutes(steps)} min
      </p>
      <div className="h-[min(660px,calc(100dvh-13rem))] w-full max-w-[350px] overflow-hidden rounded-[2rem] border-[6px] border-border-strong/60 bg-background shadow-xl">
        {steps.length ? (
          <PublicForm
            // Pergunta que entra, sai ou muda de lugar recomeça a prévia; texto editado aparece na hora.
            key={`${round}-${visible.map((field) => `${field.id}${field.type}`).join()}`}
            embedded
            form={{ name: name.trim() || "Formulário sem nome", description, fields: visible }}
            clinicName={clinicName}
            onSubmit={async () => {
              toast.info("Prévia: nada foi enviado.");
              restart();
              return null;
            }}
          />
        ) : (
          <p className="grid h-full place-items-center px-8 text-center text-sm text-muted-foreground">
            Adicione uma pergunta para ver como o paciente responde.
          </p>
        )}
      </div>
      <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="size-4" />} onClick={restart}>
        Recomeçar prévia
      </Button>
    </div>
  );
}

export function FormBuilder({ start, clinicName, onClose }: { start: BuilderStart; clinicName?: string; onClose: () => void }) {
  const confirm = useConfirm();
  const [name, setName] = useState(start.initial?.name ?? "");
  const [description, setDescription] = useState(start.initial?.description ?? "");
  const [category, setCategory] = useState<FormCategory>(start.initial?.category ?? "anamnese");
  const [fields, setFields] = useState<FormField[]>(() => toEditor(start.initial?.fields));
  const [open, setOpen] = useState<FormField["id"] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [dirty, setDirty] = useState(false);
  const create = useCreateForm();
  const update = useUpdateForm();
  const fromTemplate = useCreateFormFromTemplate();
  const saving = create.isPending || update.isPending || fromTemplate.isPending;
  const dialogRef = useRef<HTMLDivElement>(null);
  const editing = start.id !== undefined;

  function touch() {
    setDirty(true);
    setProblem(null);
  }

  function change(next: FormField[] | ((current: FormField[]) => FormField[])) {
    touch();
    setFields(next);
  }

  function add(type: FormFieldType) {
    const field = newField(type);
    change((current) => [...current, field]);
    setOpen(field.id ?? null);
  }

  async function requestClose() {
    if (
      dirty &&
      !(await confirm({
        title: "Sair sem salvar?",
        description: "As mudanças neste formulário serão perdidas.",
        confirmLabel: "Sair sem salvar",
        cancelLabel: "Continuar editando",
        tone: "danger",
      }))
    ) {
      return;
    }
    onClose();
  }

  const closeRef = useRef(requestClose);
  useEffect(() => {
    closeRef.current = requestClose;
  });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    const found = findProblem(name, fields);
    if (found) {
      setProblem(found);
      setTab("edit");
      if (found.id !== undefined) setOpen(found.id);
      toast.error(found.message);
      return;
    }
    const payload = toPayload(name, description, category, fields);
    try {
      if (start.id !== undefined) await update.mutateAsync({ id: start.id, payload });
      else if (start.templateId) await fromTemplate.mutateAsync({ templateId: start.templateId, payload });
      else await create.mutateAsync(payload);
      toast.success(editing ? "Formulário salvo." : "Formulário criado.");
      onClose();
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar. Suas mudanças continuam aqui."));
    }
  }

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={editing ? "Editar formulário" : "Novo formulário"}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) void closeRef.current();
        if (event.key !== "Tab") return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button, input, select, textarea")].filter(
          (item) => !item.hasAttribute("disabled") && item.offsetParent !== null,
        );
        const edge = event.shiftKey ? items[0] : items[items.length - 1];
        if (document.activeElement !== edge && document.activeElement !== event.currentTarget) return;
        event.preventDefault();
        (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
      }}
      // Acima da barra lateral (z-50) e abaixo das confirmações (z-60).
      className="fixed inset-0 z-[55] flex flex-col bg-background outline-none"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 sm:px-6">
        <button
          type="button"
          aria-label="Voltar para Formulários"
          onClick={() => void requestClose()}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full pl-2.5 pr-3.5 text-[13.5px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-5" />
          <span className="max-sm:sr-only">Formulários</span>
        </button>
        <span aria-hidden className="h-5 w-px shrink-0 bg-border max-sm:hidden" />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-medium">{name.trim() || (editing ? "Editar formulário" : "Novo formulário")}</h2>
        <Button isLoading={saving} leftIcon={<Save className="size-4" />} onClick={() => void save()}>
          Salvar
        </Button>
      </header>
      <div className="shrink-0 border-b border-border px-4 py-2 lg:hidden">
        <SegmentedTabs
          ariaLabel="Editor e prévia"
          variant="filter"
          size="sm"
          value={tab}
          onChange={setTab}
          items={[
            { id: "edit", label: "Perguntas" },
            { id: "preview", label: "Como o paciente vê" },
          ]}
        />
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div className={cn("overflow-y-auto px-4 py-6 sm:px-6", tab === "preview" && "max-lg:hidden")}>
          <div className="mx-auto grid max-w-2xl gap-6">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <label className="grid gap-1.5 text-[13px] font-medium">
                Nome
                <input
                  value={name}
                  maxLength={180}
                  placeholder="Ex.: Primeira consulta"
                  aria-invalid={Boolean(problem && problem.id === undefined && !name.trim())}
                  className={fieldControlClass}
                  onChange={(event) => {
                    touch();
                    setName(event.target.value);
                  }}
                />
              </label>
              <label className="grid gap-1.5 text-[13px] font-medium">
                Categoria
                <select
                  value={category}
                  className={fieldControlClass}
                  onChange={(event) => {
                    touch();
                    setCategory(event.target.value as FormCategory);
                  }}
                >
                  {CATEGORIES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-[13px] font-medium sm:col-span-2">
                Mensagem para o paciente
                <input
                  value={description}
                  maxLength={500}
                  placeholder="Aparece antes da primeira pergunta (opcional)"
                  className={fieldControlClass}
                  onChange={(event) => {
                    touch();
                    setDescription(event.target.value);
                  }}
                />
              </label>
            </div>
            {start.answered ? (
              <p className="rounded-xl bg-info-soft px-3.5 py-2.5 text-[13px] text-info">
                Este formulário já tem respostas, e elas são preservadas. Mudar o texto ou as opções de uma pergunta respondida cria uma
                pergunta nova; a antiga continua no prontuário de quem respondeu.
              </p>
            ) : null}
            <ol className="grid gap-2.5" onDrop={(event) => event.preventDefault()}>
              {fields.map((field, index) => (
                <FormFieldEditor
                  key={field.id}
                  field={field}
                  index={index}
                  total={fields.length}
                  open={open === field.id}
                  problem={problem && problem.id === field.id ? problem.message : undefined}
                  dragging={dragged === index}
                  onToggle={() => setOpen((current) => (current === field.id ? null : (field.id ?? null)))}
                  onChange={(next) => change((current) => current.map((item) => (item.id === field.id ? next : item)))}
                  onMove={(to) => change((current) => move(current, index, to))}
                  onCopy={() => {
                    const copy = copyOf(field);
                    change((current) => [...current.slice(0, index + 1), copy, ...current.slice(index + 1)]);
                    setOpen(copy.id ?? null);
                  }}
                  onRemove={() => change((current) => current.filter((item) => item.id !== field.id))}
                  onDragStart={() => {
                    setOpen(null);
                    setDragged(index);
                  }}
                  onDragEnter={() => {
                    if (dragged === null || dragged === index) return;
                    change((current) => move(current, dragged, index));
                    setDragged(index);
                  }}
                  onDragEnd={() => setDragged(null)}
                />
              ))}
            </ol>
            <section aria-labelledby="add-question">
              <h3 id="add-question" className="text-[13px] font-medium text-muted-foreground">
                {fields.length ? "Adicionar" : "Comece adicionando uma pergunta"}
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {FIELD_TYPES.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => add(item.type)}
                    className="rounded-xl border border-border bg-card p-3 text-left transition hover:border-border-strong hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex items-center gap-1.5 text-[13px] font-medium">
                      <Plus className="size-3.5 text-primary" aria-hidden="true" /> {item.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{item.hint}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
        <aside
          aria-label="Como o paciente vê"
          className={cn("overflow-y-auto border-border bg-secondary/30 px-4 py-6 lg:border-l", tab === "edit" && "max-lg:hidden")}
        >
          <PhonePreview name={name} description={description} clinicName={clinicName} fields={fields} />
        </aside>
      </div>
    </div>,
    document.body,
  );
}
