/** Regras do editor de formulários, sem dependência de React. */

import type { FormCategory, FormField, FormFieldType, FormPayload } from "./types.ts";

export const FIELD_TYPES: Array<{ type: FormFieldType; label: string; hint: string }> = [
  { type: "radio", label: "Escolha única", hint: "Um toque e segue" },
  { type: "checkbox", label: "Várias escolhas", hint: "Marca quantas quiser" },
  { type: "scale", label: "Escala", hint: "De 0 a 10, por exemplo" },
  { type: "short_text", label: "Texto curto", hint: "Uma linha" },
  { type: "long_text", label: "Texto longo", hint: "Resposta aberta" },
  { type: "date", label: "Data", hint: "Dia, mês e ano" },
  { type: "number", label: "Número", hint: "Idade, quantidade" },
  { type: "heading", label: "Nova parte", hint: "Agrupa as próximas perguntas" },
];

export const CATEGORIES: Array<{ value: FormCategory; label: string }> = [
  { value: "anamnese", label: "Anamnese" },
  { value: "avaliacao", label: "Avaliação" },
  { value: "evolucao", label: "Evolução" },
  { value: "escalas", label: "Escalas" },
  { value: "questionario", label: "Questionário" },
  { value: "outro", label: "Outro" },
];

export function typeLabel(type: FormFieldType): string {
  // "Seleção" é o formato antigo: no celular responde igual a "Escolha única".
  return type === "select" ? "Escolha única" : (FIELD_TYPES.find((item) => item.type === type)?.label ?? "Pergunta");
}

export const hasOptions = (type: FormFieldType) => type === "radio" || type === "checkbox" || type === "select";

export const isSaved = (id: FormField["id"]) => typeof id === "number" || /^\d+$/.test(String(id ?? ""));

const tempId = () => `tmp-${crypto.randomUUID()}`;

export function newField(type: FormFieldType): FormField {
  const config = hasOptions(type)
    ? { options: ["", ""] }
    : type === "scale"
      ? { min: 0, max: 10, step: 1, min_label: "", max_label: "" }
      : type === "long_text"
        ? { max_length: 2000 }
        : type === "short_text"
          ? { max_length: 255 }
          : {};
  return { id: tempId(), type, label: "", placeholder: "", help_text: "", required: false, order: 0, is_visible: true, config };
}

export function toEditor(fields: FormField[] = []): FormField[] {
  return fields.map((field) => ({
    ...field,
    id: isSaved(field.id) ? field.id : tempId(),
    config: { ...(field.config ?? {}) },
    is_visible: field.is_visible ?? true,
  }));
}

export function copyOf(field: FormField): FormField {
  // Sem o internal_id: numa escala padronizada, dois iguais estragariam a pontuação.
  return { ...field, id: tempId(), internal_id: "", config: { ...field.config, ...(field.config.options ? { options: [...field.config.options] } : {}) } };
}

/** Troca o tipo aproveitando o que faz sentido no novo. */
export function changeType(field: FormField, type: FormFieldType): FormField {
  if (hasOptions(field.type) && hasOptions(type)) return { ...field, type };
  return { ...newField(type), id: field.id, label: field.label, help_text: field.help_text, required: type === "heading" ? false : field.required };
}

export function move<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export interface Problem {
  id?: FormField["id"];
  message: string;
}

export function findProblem(name: string, fields: FormField[]): Problem | null {
  if (!name.trim()) return { message: "Dê um nome ao formulário." };
  if (!fields.some((field) => field.type !== "heading")) return { message: "Adicione pelo menos uma pergunta." };
  for (const field of fields) {
    if (!field.label.trim()) return { id: field.id, message: field.type === "heading" ? "Dê um nome a esta parte." : "Escreva a pergunta." };
    if (hasOptions(field.type)) {
      const options = cleanOptions(field.config.options);
      if (options.length < 2) return { id: field.id, message: "Escreva pelo menos duas opções." };
      if (new Set(options.map((item) => item.toLowerCase())).size !== options.length) return { id: field.id, message: "Há opções repetidas." };
    }
    if (field.type === "scale") {
      const { min = 1, max = 10 } = field.config;
      if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max) return { id: field.id, message: "Na escala, o começo deve ser menor que o fim." };
    }
  }
  return null;
}

export const cleanOptions = (options: string[] | undefined) => (options ?? []).map((item) => item.trim()).filter(Boolean);

export function toPayload(name: string, description: string, category: FormCategory, fields: FormField[]): FormPayload {
  return {
    name: name.trim(),
    description: description.trim(),
    category,
    fields: fields.map(({ id, ...field }, index) => ({
      ...field,
      // O id diz ao servidor qual pergunta é esta: as respostas dela são preservadas.
      ...(isSaved(id) ? { id: Number(id) } : {}),
      label: field.label.trim(),
      order: index + 1,
      config: hasOptions(field.type) ? { ...field.config, options: cleanOptions(field.config.options) } : field.config,
    })),
  };
}

/** Como o paciente vê. Pergunta nova ganha um número só da prévia. */
export function previewFields(fields: FormField[]) {
  return fields
    .filter((field) => field.is_visible !== false)
    .map((field, index) => ({
      id: isSaved(field.id) ? Number(field.id) : -(index + 1),
      type: field.type,
      label: field.label.trim() || (field.type === "heading" ? "Nova parte" : "Pergunta sem texto"),
      placeholder: field.placeholder,
      help_text: field.help_text,
      required: Boolean(field.required),
      config: hasOptions(field.type) ? { ...field.config, options: cleanOptions(field.config.options) } : field.config,
    }));
}
