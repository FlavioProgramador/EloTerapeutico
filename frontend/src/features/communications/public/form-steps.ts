/** Regras do formulário respondido uma pergunta por vez, sem dependência de React. */

import { emptyAnswer, type PublicField } from "./public-form-rules.ts";

export type Answers = Record<string, unknown>;

export interface Step {
  field: PublicField;
  /** Título da parte em que a pergunta está. */
  section: string;
  sectionHelp: string;
  /** Primeira pergunta da parte: só nela aparece o texto de apoio. */
  opensSection: boolean;
}

/** Títulos não são telas: viram o rótulo das perguntas que vêm depois deles. */
export function buildSteps(fields: PublicField[]): Step[] {
  const steps: Step[] = [];
  let section = "";
  let sectionHelp = "";
  let opensSection = false;
  for (const field of fields) {
    if (field.type === "heading") {
      section = field.label;
      sectionHelp = field.help_text ?? "";
      opensSection = true;
      continue;
    }
    steps.push({ field, section, sectionHelp, opensSection });
    opensSection = false;
  }
  return steps;
}

/** De marcar leva uns 10 segundos; de escrever, uns 45. */
export function estimateMinutes(steps: Step[]): number {
  const quick = new Set(["radio", "checkbox", "scale", "select", "date", "number"]);
  const seconds = steps.reduce((total, { field }) => total + (quick.has(field.type) ? 10 : field.type === "short_text" ? 20 : 45), 0);
  return Math.max(1, Math.round(seconds / 60));
}

const decimal = (value: string) => Number(value.trim().replace(",", "."));

/** Mesmas conferências do servidor, para avisar na hora. Nulo quando está tudo certo. */
export function answerProblem(field: PublicField, value: unknown): string | null {
  if (emptyAnswer(value) || (typeof value === "string" && !value.trim())) {
    return field.required ? "Esta pergunta precisa de resposta." : null;
  }
  if (field.type === "number" || field.type === "scale") {
    const number = typeof value === "number" ? value : decimal(String(value));
    if (!Number.isFinite(number)) return "Informe um número.";
    const { min, max } = field.config ?? {};
    if (min !== undefined && number < min) return `O menor valor é ${min}.`;
    if (max !== undefined && number > max) return `O maior valor é ${max}.`;
  }
  return null;
}

export function firstProblem(steps: Step[], answers: Answers): { index: number; message: string } | null {
  for (const [index, { field }] of steps.entries()) {
    const message = answerProblem(field, answers[String(field.id)]);
    if (message) return { index, message };
  }
  return null;
}

/** Onde retomar: a primeira sem resposta depois da última respondida. */
export function resumeIndex(steps: Step[], answers: Answers): number {
  let last = -1;
  steps.forEach(({ field }, index) => {
    if (!emptyAnswer(answers[String(field.id)])) last = index;
  });
  return Math.min(last + 1, steps.length);
}

export function answeredCount(steps: Step[], answers: Answers): number {
  return steps.filter(({ field }) => !emptyAnswer(answers[String(field.id)])).length;
}

/** Só o que é deste formulário e tem conteúdo vai para o servidor. */
export function payloadOf(steps: Step[], answers: Answers): Answers {
  const entries: Array<[string, unknown]> = [];
  for (const { field } of steps) {
    const value = answers[String(field.id)];
    if (!emptyAnswer(value) && !(typeof value === "string" && !value.trim())) entries.push([String(field.id), value]);
  }
  return Object.fromEntries(entries);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function answerLabel(field: PublicField, value: unknown): string {
  if (emptyAnswer(value)) return "Sem resposta";
  if (Array.isArray(value)) return value.join(", ");
  const date = field.type === "date" ? ISO_DATE.exec(String(value)) : null;
  return date ? `${date[3]}/${date[2]}/${date[1]}` : String(value);
}

/* ── Rascunho no aparelho ────────────────────────────────────────────────── */

const DRAFT_PREFIX = "elo:formulario:";
const DRAFT_MAX_MS = 7 * 24 * 60 * 60 * 1000;

/** Guarda o resumo do link, nunca o link: ele dá acesso ao formulário. */
export async function draftKey(token: string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return DRAFT_PREFIX + [...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function packDraft(answers: Answers, expiresAt: string | undefined, now: number): string {
  const linkEnd = expiresAt ? Date.parse(expiresAt) : NaN;
  const until = Math.min(now + DRAFT_MAX_MS, Number.isFinite(linkEnd) ? linkEnd : Infinity);
  return JSON.stringify({ until, answers });
}

/** Nulo quando venceu, está corrompido ou não sobrou resposta deste formulário. */
export function unpackDraft(raw: string | null, steps: Step[], now: number): Answers | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { until?: unknown; answers?: unknown };
    if (typeof data.until !== "number" || data.until <= now || !data.answers || typeof data.answers !== "object") return null;
    const answers = payloadOf(steps, data.answers as Answers);
    return Object.keys(answers).length ? answers : null;
  } catch {
    return null;
  }
}

