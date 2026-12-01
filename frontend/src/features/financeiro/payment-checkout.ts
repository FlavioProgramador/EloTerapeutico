/** Regras do botão "Cobrar agora", sem dependência de React. */

/** Token do link público de pagamento (último trecho de /comunicacoes/acao/<token>). */
export function tokenFromLink(link: string): string | null {
  try {
    return /\/comunicacoes\/acao\/([^/]+)\/?$/.exec(new URL(link).pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Só abre o checkout do Mercado Pago, mesmo que a resposta venha diferente. */
export function isMercadoPagoUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && /(^|\.)mercadopago\.com(\.[a-z]{2})?$/.test(hostname);
  } catch {
    return false;
  }
}
