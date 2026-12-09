import { LIA_DRAFT_PARAM, LIA_DRAFT_VALUE, liaDraftStore } from "@/features/assistant/lia-draft-store";

import type { FormPayload } from "./types";

export { LIA_DRAFT_PARAM, LIA_DRAFT_VALUE };
export const LIA_DRAFT_URL = `/dashboard/formularios?${LIA_DRAFT_PARAM}=${LIA_DRAFT_VALUE}`;

function isFormPayload(value: unknown): value is FormPayload {
  const form = value as Partial<FormPayload> | null;
  return Boolean(form) && typeof form?.name === "string" && Array.isArray(form?.fields);
}

/** Formulário escrito pela Lia, aberto no editor de formulários sem salvar nada. */
const store = liaDraftStore("elo:lia-form-draft", isFormPayload);

export const saveLiaDraft = store.save;
export const liaDraftSnapshot = store.snapshot;
export const subscribeLiaDraft = store.subscribe;
export const parseLiaDraft = store.parse;
export const clearLiaDraft = store.clear;
