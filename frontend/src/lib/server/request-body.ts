/**
 * Leitura do corpo das requisições no BFF com teto de tamanho.
 *
 * O BFF precisa ler o corpo inteiro antes de repassá-lo ao Django. Sem teto,
 * qualquer cliente (inclusive fora do navegador, que controla cookie e CSRF)
 * poderia mandar corpos enormes e esgotar a memória do processo Next.js.
 */

const MIB = 1024 * 1024;

/** Uploads clínicos aceitam até 10 MiB no Django; a margem cobre o envelope multipart. */
export const DEFAULT_MAX_MULTIPART_BYTES = 12 * MIB;
/** JSON e formulários simples. */
export const DEFAULT_MAX_BODY_BYTES = 1 * MIB;

export class BodyTooLargeError extends Error {
  readonly maxBytes: number;

  constructor(maxBytes: number) {
    super("REQUEST_BODY_TOO_LARGE");
    this.name = "BodyTooLargeError";
    this.maxBytes = maxBytes;
  }
}

function readLimit(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function maxBodyBytesFor(
  contentType: string | null,
  env: Record<string, string | undefined> = process.env,
): number {
  if ((contentType || "").toLowerCase().includes("multipart/form-data")) {
    return readLimit(env.BFF_MAX_UPLOAD_BYTES, DEFAULT_MAX_MULTIPART_BYTES);
  }
  return readLimit(env.BFF_MAX_BODY_BYTES, DEFAULT_MAX_BODY_BYTES);
}

/**
 * Lê o corpo até `maxBytes`. Rejeita cedo pelo `content-length` e, quando o
 * cabeçalho falta ou mente, conta os bytes do stream e aborta ao passar do teto.
 */
export async function readLimitedBody(
  request: Request,
  maxBytes: number,
): Promise<ArrayBuffer> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BodyTooLargeError(maxBytes);
  }
  if (!request.body) return new ArrayBuffer(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError(maxBytes);
    }
    chunks.push(value);
  }

  const buffer = new ArrayBuffer(total);
  const view = new Uint8Array(buffer);
  let offset = 0;
  for (const chunk of chunks) {
    view.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

export function bodyTooLargePayload(maxBytes: number) {
  return {
    error: {
      code: "REQUEST_BODY_TOO_LARGE",
      message: `O envio excede o limite de ${Math.floor(maxBytes / MIB) || 1} MB.`,
    },
  };
}
