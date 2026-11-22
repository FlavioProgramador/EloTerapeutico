import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const AUTH_GATEWAY_PUBLIC_ERROR = {
  code: "AUTH_GATEWAY_UNAVAILABLE",
  message: "O serviço de autenticação está temporariamente indisponível.",
} as const;

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const TRUSTED_FETCH_SITES = new Set(["same-origin", "same-site", "none"]);

export interface GatewayUnavailablePayload {
  error: typeof AUTH_GATEWAY_PUBLIC_ERROR;
  request_id: string;
}

export interface GatewayUnavailableLog {
  event: "auth_gateway_unavailable";
  request_id: string;
  error_type: string;
}

export function shouldUseSecureCookies(
  nodeEnv: string | undefined = process.env.NODE_ENV,
  ci: string | undefined = process.env.CI,
  allowInsecureCiCookies: string | undefined =
    process.env.AUTH_ALLOW_INSECURE_COOKIES_FOR_TESTS,
): boolean {
  if (nodeEnv !== "production") return false;
  const explicitCiOverride =
    ci === "true" && allowInsecureCiCookies === "true";
  return !explicitCiOverride;
}

export function sanitizeRequestId(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  if (!normalized || !SAFE_REQUEST_ID.test(normalized)) return null;
  return normalized;
}

export function isTrustedOriginValue(
  origin: string | null,
  requestOrigin: string,
  fetchSite: string | null,
): boolean {
  if (origin) {
    try {
      return new URL(origin).origin === requestOrigin;
    } catch {
      return false;
    }
  }

  return fetchSite === null || TRUSTED_FETCH_SITES.has(fetchSite);
}

export function csrfTokensMatch(
  cookieToken: string | null | undefined,
  headerToken: string | null | undefined,
): boolean {
  if (!cookieToken || !headerToken) return false;
  const cookieBuffer = Buffer.from(cookieToken);
  const headerBuffer = Buffer.from(headerToken);
  if (cookieBuffer.length !== headerBuffer.length) return false;
  return timingSafeEqual(cookieBuffer, headerBuffer);
}

/** Cabeçalhos que levam o IP real do navegador do BFF ao Django. */
export const BFF_CLIENT_IP_HEADER = "x-elo-client-ip";
export const BFF_PROXY_TOKEN_HEADER = "x-elo-proxy-token";

export interface ClientIpForwardingConfig {
  /** Segredo compartilhado com o Django (`BFF_PROXY_SECRET`). */
  secret?: string;
  /** Cabeçalho que a plataforma de hospedagem preenche com o IP do cliente. */
  headerName?: string;
  /** Posição contada da direita quando o cabeçalho é uma lista (`X-Forwarded-For`). */
  hops?: number;
}

/** Normaliza `ip`, `ip:porta` e `[ipv6]:porta`; devolve `null` se não for IP. */
export function parseClientIpCandidate(value: string | null | undefined): string | null {
  let candidate = value?.trim().replace(/^"|"$/g, "") ?? "";
  if (!candidate) return null;

  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(candidate);
  if (bracketed) {
    candidate = bracketed[1];
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }

  return isIP(candidate) ? candidate.toLowerCase() : null;
}

/**
 * Lê o IP do cliente de um cabeçalho que a plataforma controla.
 *
 * Só configure um cabeçalho que o proxy da hospedagem sobrescreve ou ao qual
 * acrescenta o IP; um cabeçalho que o navegador consegue definir sozinho
 * permitiria burlar o rate limit.
 */
export function resolveTrustedClientIp(
  headers: Pick<Headers, "get">,
  headerName: string | undefined,
  hops = 1,
): string | null {
  const name = headerName?.trim().toLowerCase();
  if (!name) return null;
  const raw = headers.get(name);
  if (!raw) return null;

  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const position = Number.isInteger(hops) && hops > 0 ? hops : 1;
  if (position > parts.length) return null;
  return parseClientIpCandidate(parts[parts.length - position]);
}

export function clientIpForwardingHeaders(
  headers: Pick<Headers, "get">,
  config: ClientIpForwardingConfig = {
    secret: process.env.BFF_PROXY_SECRET,
    headerName: process.env.BFF_CLIENT_IP_HEADER,
    hops: Number(process.env.BFF_CLIENT_IP_HOPS || 1),
  },
): Record<string, string> {
  const secret = config.secret?.trim();
  if (!secret) return {};
  const clientIp = resolveTrustedClientIp(headers, config.headerName, config.hops);
  if (!clientIp) return {};
  return {
    [BFF_CLIENT_IP_HEADER]: clientIp,
    [BFF_PROXY_TOKEN_HEADER]: secret,
  };
}

export function gatewayUnavailablePayload(
  requestId: string,
): GatewayUnavailablePayload {
  return {
    error: AUTH_GATEWAY_PUBLIC_ERROR,
    request_id: requestId,
  };
}

export function gatewayUnavailableLog(
  requestId: string,
  error?: unknown,
): GatewayUnavailableLog {
  return {
    event: "auth_gateway_unavailable",
    request_id: requestId,
    error_type:
      error instanceof Error && error.name
        ? error.name
        : error === undefined
          ? "UnknownError"
          : typeof error,
  };
}
