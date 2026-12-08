import type { FormPayload } from "./types";

/** Rascunho de formulário escrito pela Lia, entregue ao editor pela aba atual.
 * Fica só no sessionStorage até o editor fechar: nada é salvo no servidor
 * antes de o terapeuta revisar e clicar em salvar. */
const KEY = "elo:lia-form-draft";
export const LIA_DRAFT_PARAM = "rascunho";
export const LIA_DRAFT_VALUE = "lia";
export const LIA_DRAFT_URL = `/dashboard/formularios?${LIA_DRAFT_PARAM}=${LIA_DRAFT_VALUE}`;

export interface LiaFormDraft {
  /** Distingue um rascunho do próximo, para o editor reabrir com o novo. */
  savedAt: number;
  form: FormPayload;
}

export function saveLiaDraft(form: FormPayload) {
  window.sessionStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), form }));
}

/** Texto cru guardado: estável entre leituras, serve de snapshot para useSyncExternalStore. */
export function liaDraftSnapshot(): string | null {
  return window.sessionStorage.getItem(KEY);
}

export function subscribeLiaDraft(): () => void {
  // Só a própria aba grava o rascunho, sempre antes de navegar: não há o que escutar.
  return () => undefined;
}

export function parseLiaDraft(raw: string | null): LiaFormDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LiaFormDraft> | null;
    const form = value?.form;
    if (!value || typeof value.savedAt !== "number" || !form || typeof form.name !== "string" || !Array.isArray(form.fields)) {
      return null;
    }
    return { savedAt: value.savedAt, form };
  } catch {
    return null;
  }
}

export function clearLiaDraft() {
  window.sessionStorage.removeItem(KEY);
}
