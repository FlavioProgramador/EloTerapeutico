/**
 * Content-Security-Policy das páginas.
 *
 * Scripts só rodam com o nonce gerado a cada requisição pelo proxy
 * (`src/proxy.ts`); não há `'unsafe-inline'` em `script-src`. Com
 * `'strict-dynamic'`, os chunks que o runtime do Next carrega a partir de um
 * script com nonce também são aceitos, e qualquer script injetado no HTML sem o
 * nonce é bloqueado.
 *
 * Estilos ainda aceitam `'unsafe-inline'`: atributos `style` de animações e do
 * LiveKit não recebem nonce. Estilo inline não executa código.
 *
 * Sem imports com alias: o arquivo é usado pelo proxy, pelo next.config e pelos
 * testes em Node puro.
 */

export function liveKitConnectSources(configured: string | undefined): string[] {
  const value = configured?.trim();
  if (!value) return [];
  try {
    const parsed = new URL(value);
    const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if (local && ["ws:", "http:"].includes(parsed.protocol)) {
      // `livekit-server --dev` na própria máquina, só para desenvolvimento.
      return [`http://${parsed.host}`, `ws://${parsed.host}`];
    }
    if (!["wss:", "https:"].includes(parsed.protocol)) return [];
    const sources = [`https://${parsed.host}`, `wss://${parsed.host}`];
    // O LiveKit Cloud troca de região em falhas e reconexões usando
    // <projeto>.<região>.production.livekit.cloud. O CSP não aceita curinga
    // no meio do host, então liberamos só o domínio de produção do LiveKit Cloud.
    if (parsed.hostname.endsWith(".livekit.cloud")) {
      sources.push(
        "https://*.production.livekit.cloud",
        "wss://*.production.livekit.cloud",
      );
    }
    return sources;
  } catch {
    return [];
  }
}

/** Nonce de 128 bits em base64, novo a cada requisição. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export type PageCspOptions = {
  nonce: string;
  isDevelopment: boolean;
  liveKitUrl?: string;
};

export function buildPageCsp({
  nonce,
  isDevelopment,
  liveKitUrl,
}: PageCspOptions): string {
  const scripts = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    // O React usa eval só em desenvolvimento, para reconstruir pilhas de erro.
    ...(isDevelopment ? ["'unsafe-eval'"] : []),
  ].join(" ");
  const connect = ["'self'", ...liveKitConnectSources(liveKitUrl)].join(" ");

  return [
    "default-src 'self'",
    `script-src ${scripts}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    `connect-src ${connect}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * Política das rotas que não são página (`/api`, arquivos estáticos): nada
 * dessas respostas deve rodar script nem ser embutido em outro site.
 */
export const NON_PAGE_CSP =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
