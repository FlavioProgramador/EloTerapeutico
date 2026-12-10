import { LIA_DRAFT_PARAM, LIA_DRAFT_VALUE, liaDraftStore } from "@/features/assistant/lia-draft-store";

import type { DocumentTemplatePayload } from "./types";

export { LIA_DRAFT_PARAM, LIA_DRAFT_VALUE };
export const LIA_TEMPLATE_DRAFT_URL = `/dashboard/documentos?tab=templates&${LIA_DRAFT_PARAM}=${LIA_DRAFT_VALUE}`;

export type LiaTemplateDraft = Pick<
  DocumentTemplatePayload,
  "name" | "description" | "category" | "document_type" | "content"
>;

function isTemplateDraft(value: unknown): value is LiaTemplateDraft {
  const draft = value as Partial<LiaTemplateDraft> | null;
  return (
    Boolean(draft) &&
    typeof draft?.name === "string" &&
    typeof draft?.content === "string" &&
    typeof draft?.document_type === "string"
  );
}

/** Modelo de documento escrito pela Lia, aberto no editor de modelos sem salvar nada. */
export const liaTemplateDraft = liaDraftStore("elo:lia-template-draft", isTemplateDraft);
