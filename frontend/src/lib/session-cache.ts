/** O que o cache do React Query oferece e esta regra usa. */
interface ClearableCache {
  clear: () => void;
}

/**
 * O cache guarda nomes de pacientes, agenda e valores de quem está conectado, e sair
 * não recarrega a página. Aqui ele é esvaziado quando a pessoa sai ou outra entra,
 * inclusive o que ainda estava a caminho.
 */
export function createSessionCache(cache: ClearableCache) {
  let current: number | null = null;

  return {
    /** Chamar antes de mostrar a pessoa na tela. A mesma pessoa mantém o cache. */
    enter(userId: number) {
      if (current !== null && current !== userId) cache.clear();
      current = userId;
    },
    leave() {
      // Sem ninguém conectado só há dado público (planos, provedores de login).
      if (current !== null) cache.clear();
      current = null;
    },
  };
}
