/**
 * Regras puras do rascunho de evolução com a Lia (sem React e sem "@/"),
 * testadas direto pelo `node --test`.
 */

export const DRAFT_SECTIONS = [
  "Relato e temas trazidos",
  "Intervenções e manejo",
  "Observações do terapeuta",
  "Encaminhamentos e próximos passos",
] as const;

export const MIN_NOTES_CHARS = 20;
export const MAX_NOTES_CHARS = 6000;

/** O editor é Markdown: os títulos de seção viram negrito. */
export function draftToMarkdown(draft: string) {
  return draft
    .split("\n")
    .map((line) => {
      const title = line.trim().replace(/:$/, "");
      return DRAFT_SECTIONS.includes(title as (typeof DRAFT_SECTIONS)[number]) ? `**${title}**` : line;
    })
    .join("\n")
    .trim();
}

export function mergeDraft(current: string, draft: string, mode: "replace" | "append") {
  const text = draftToMarkdown(draft);
  if (mode === "replace" || !current.trim()) return text;
  return `${current.trim()}\n\n${text}`;
}

/** Por que ainda não dá para pedir o rascunho (ou null). */
export function notesProblem(notes: string) {
  const length = notes.trim().length;
  if (length < MIN_NOTES_CHARS) return "Escreva algumas anotações da sessão no editor para a Lia organizar.";
  if (length > MAX_NOTES_CHARS) return `As anotações passam de ${MAX_NOTES_CHARS} caracteres. Resuma ou divida em partes.`;
  return null;
}
