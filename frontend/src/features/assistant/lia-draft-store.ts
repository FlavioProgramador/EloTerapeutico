/** Rascunho escrito pela Lia e entregue a um editor da mesma aba.
 * Fica só no sessionStorage até o editor fechar: nada é salvo no servidor
 * antes de o terapeuta revisar e clicar em salvar. */
export interface LiaDraft<T> {
  /** Distingue um rascunho do próximo, para o editor reabrir com o novo. */
  savedAt: number;
  value: T;
}

export const LIA_DRAFT_PARAM = "rascunho";
export const LIA_DRAFT_VALUE = "lia";

export function liaDraftStore<T>(key: string, isValid: (value: unknown) => value is T) {
  return {
    save(value: T) {
      window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }));
    },
    /** Texto cru guardado: estável entre leituras, serve de snapshot para useSyncExternalStore. */
    snapshot(): string | null {
      return window.sessionStorage.getItem(key);
    },
    subscribe(): () => void {
      // Só a própria aba grava o rascunho, sempre antes de navegar: não há o que escutar.
      return () => undefined;
    },
    parse(raw: string | null): LiaDraft<T> | null {
      if (!raw) return null;
      try {
        const data = JSON.parse(raw) as Partial<LiaDraft<unknown>> | null;
        if (!data || typeof data.savedAt !== "number" || !isValid(data.value)) return null;
        return { savedAt: data.savedAt, value: data.value };
      } catch {
        return null;
      }
    },
    clear() {
      window.sessionStorage.removeItem(key);
    },
  };
}
