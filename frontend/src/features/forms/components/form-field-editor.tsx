"use client";

import { useEffect, useId, useRef } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, GripVertical, Plus, Trash2, X } from "lucide-react";

import { SwitchRow } from "@/components/ui/form-kit";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { changeType, FIELD_TYPES, hasOptions, typeLabel } from "../form-model";
import type { FormField, FormFieldType } from "../types";

interface Props {
  field: FormField;
  index: number;
  total: number;
  open: boolean;
  problem?: string;
  dragging: boolean;
  onToggle: () => void;
  onChange: (field: FormField) => void;
  onMove: (to: number) => void;
  onCopy: () => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDragEnter: () => void;
  onDragEnd: () => void;
}

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30";

function Options({ field, onChange }: { field: FormField; onChange: (options: string[]) => void }) {
  const options = field.config.options ?? [];
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-[13px] font-medium">Opções</legend>
      {options.map((option, index) => (
        <div key={index} className="flex gap-1.5">
          <input
            aria-label={`Opção ${index + 1}`}
            value={option}
            maxLength={120}
            placeholder={`Opção ${index + 1}`}
            className={fieldControlClass}
            onChange={(event) => onChange(options.map((item, position) => (position === index ? event.target.value : item)))}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              onChange([...options.slice(0, index + 1), "", ...options.slice(index + 1)]);
            }}
          />
          <button
            type="button"
            aria-label={`Remover opção ${index + 1}`}
            disabled={options.length <= 2}
            className={cn(iconButton, "size-11")}
            onClick={() => onChange(options.filter((_, position) => position !== index))}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...options, ""])}
        className="inline-flex items-center gap-1.5 justify-self-start rounded-lg px-2 py-1.5 text-[13px] font-medium text-primary hover:bg-primary/10"
      >
        <Plus className="size-4" aria-hidden="true" /> Adicionar opção
      </button>
    </fieldset>
  );
}

/** Uma pergunta no editor: fechada mostra o resumo, aberta mostra tudo o que dá para mudar. */
export function FormFieldEditor(props: Props) {
  const { field, index, total, open, problem, onChange } = props;
  const id = useId();
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (problem) row.current?.scrollIntoView({ block: "nearest" });
  }, [problem]);
  const heading = field.type === "heading";
  const set = (patch: Partial<FormField>) => onChange({ ...field, ...patch });
  const setConfig = (patch: Partial<FormField["config"]>) => set({ config: { ...field.config, ...patch } });
  const number = (value: string) => (value.trim() === "" ? NaN : Number(value));

  return (
    <li
      ref={row}
      onDragEnter={props.onDragEnter}
      onDragOver={(event) => event.preventDefault()}
      className={cn(
        "rounded-2xl border bg-card transition",
        problem ? "border-danger" : open ? "border-primary/50" : "border-border",
        props.dragging && "opacity-40",
        heading && !open && "border-dashed",
      )}
    >
      <div className="flex items-center gap-1 p-2">
        <span
          draggable
          title="Arraste para mudar a ordem"
          aria-hidden="true"
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            props.onDragStart();
          }}
          onDragEnd={props.onDragEnd}
          className="hidden cursor-grab p-2 text-muted-foreground active:cursor-grabbing sm:block"
        >
          <GripVertical className="size-4" />
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={props.onToggle}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-sm font-medium", !field.label.trim() && "text-muted-foreground")}>
              {field.label.trim() || (heading ? "Nova parte" : "Pergunta sem texto")}
            </span>
            <span className="block text-xs text-muted-foreground">
              {typeLabel(field.type)}
              {field.required ? " · obrigatória" : ""}
              {field.is_visible === false ? " · oculta" : ""}
            </span>
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
        <button type="button" aria-label="Subir" disabled={index === 0} className={iconButton} onClick={() => props.onMove(index - 1)}>
          <ArrowUp className="size-4" />
        </button>
        <button type="button" aria-label="Descer" disabled={index === total - 1} className={iconButton} onClick={() => props.onMove(index + 1)}>
          <ArrowDown className="size-4" />
        </button>
      </div>
      {open ? (
        <div id={`${id}-body`} className="grid gap-4 border-t border-border p-4">
          {problem ? (
            <p role="alert" className="text-[13px] text-danger">
              {problem}
            </p>
          ) : null}
          <label className="grid gap-1.5 text-[13px] font-medium">
            {heading ? "Nome da parte" : "Pergunta"}
            <input
              autoFocus
              value={field.label}
              maxLength={180}
              placeholder={heading ? "Ex.: Sobre a sua rotina" : "Ex.: Como está o seu sono?"}
              aria-invalid={Boolean(problem) && !field.label.trim()}
              className={fieldControlClass}
              onChange={(event) => set({ label: event.target.value })}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-[13px] font-medium">
              Como responde
              <select
                value={field.type === "select" ? "radio" : field.type}
                className={fieldControlClass}
                onChange={(event) => onChange(changeType(field, event.target.value as FormFieldType))}
              >
                {FIELD_TYPES.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-[13px] font-medium">
              Texto de apoio
              <input
                value={field.help_text ?? ""}
                maxLength={255}
                placeholder="Opcional"
                className={fieldControlClass}
                onChange={(event) => set({ help_text: event.target.value })}
              />
            </label>
          </div>
          {hasOptions(field.type) ? <Options field={field} onChange={(options) => setConfig({ options })} /> : null}
          {field.type === "radio" ? (
            <SwitchRow
              title="Aceitar outra resposta"
              description="Mostra um campo para escrever."
              checked={Boolean(field.config.allow_other)}
              onChange={(allow_other) => setConfig({ allow_other })}
            />
          ) : null}
          {field.type === "scale" ? (
            <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-2">
              {(
                [
                  ["min", "min_label", "Começa em", "Ex.: Nada", 1],
                  ["max", "max_label", "Vai até", "Ex.: Muito", 10],
                ] as const
              ).map(([key, labelKey, title, example, fallback]) => (
                <div key={key} className="contents">
                  <label className="grid gap-1.5 text-[13px] font-medium">
                    {title}
                    <input
                      type="number"
                      value={Number.isNaN(field.config[key]) ? "" : (field.config[key] ?? fallback)}
                      className={fieldControlClass}
                      onChange={(event) => setConfig({ [key]: number(event.target.value) })}
                    />
                  </label>
                  <label className="grid gap-1.5 text-[13px] font-medium">
                    Que quer dizer
                    <input
                      value={field.config[labelKey] ?? ""}
                      maxLength={40}
                      placeholder={example}
                      className={fieldControlClass}
                      onChange={(event) => setConfig({ [labelKey]: event.target.value })}
                    />
                  </label>
                </div>
              ))}
            </div>
          ) : null}
          {field.type === "short_text" || field.type === "long_text" ? (
            <label className="grid gap-1.5 text-[13px] font-medium">
              Exemplo dentro do campo
              <input
                value={field.placeholder ?? ""}
                maxLength={255}
                placeholder="Opcional"
                className={fieldControlClass}
                onChange={(event) => set({ placeholder: event.target.value })}
              />
            </label>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-border pt-3">
            {heading ? (
              <span className="text-xs text-muted-foreground">O nome aparece acima das próximas perguntas.</span>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-2.5 text-[13px] font-medium">
                <input
                  type="checkbox"
                  checked={Boolean(field.required)}
                  className="size-4.5 accent-primary"
                  onChange={(event) => set({ required: event.target.checked })}
                />
                Resposta obrigatória
              </label>
            )}
            <span className="flex gap-1">
              <button type="button" className={cn(iconButton, "w-auto gap-1.5 px-2.5 text-[13px] inline-flex")} onClick={props.onCopy}>
                <Copy className="size-4" aria-hidden="true" /> Duplicar
              </button>
              <button
                type="button"
                className={cn(iconButton, "inline-flex w-auto gap-1.5 px-2.5 text-[13px] hover:bg-danger-soft hover:text-danger")}
                onClick={props.onRemove}
              >
                <Trash2 className="size-4" aria-hidden="true" /> Remover
              </button>
            </span>
          </div>
        </div>
      ) : null}
    </li>
  );
}
