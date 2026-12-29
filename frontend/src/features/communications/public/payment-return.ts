/**
 * Volta do Mercado Pago sem mandar o link pessoal do paciente para fora.
 *
 * Antes de sair, a página guarda o token no sessionStorage (só esta aba, só este site).
 * Na volta, `/comunicacoes/pagamento` o recupera e reabre a página da cobrança.
 */

const KEY = "elo:pagamento-em-andamento";
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function rememberPayment(token: string, store: () => Store): void {
  try {
    store().setItem(KEY, token);
  } catch {
    // Navegador sem armazenamento: a volta cai na mensagem genérica.
  }
}

/** Endereço da cobrança que estava em andamento nesta aba, ou null. Usado uma vez só. */
export function takePaymentPath(store: () => Store): string | null {
  try {
    const token = store().getItem(KEY);
    store().removeItem(KEY);
    return token && TOKEN.test(token) ? `/comunicacoes/acao/${token}?retorno=1` : null;
  } catch {
    return null;
  }
}
