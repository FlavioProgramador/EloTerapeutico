import { NextResponse, type NextRequest } from "next/server";

/** Provedores com rota no BFF. O backend decide quais estão configurados. */
export const OAUTH_PROVIDERS = new Set(["google", "microsoft"]);

export const OAUTH_FLOW_MAX_AGE_SECONDS = 10 * 60;
export const OAUTH_PENDING_MAX_AGE_SECONDS = 15 * 60;

const NO_STORE = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export function isKnownProvider(provider: string): boolean {
  return OAUTH_PROVIDERS.has(provider);
}

/** Aceita só caminhos internos; qualquer outra coisa vira o padrão. */
export function internalPath(candidate: string | null | undefined, fallback = ""): string {
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//") || candidate.includes("\\")) {
    return fallback;
  }
  return candidate.slice(0, 300);
}

/** Redireciona dentro do próprio site, sem cache. */
export function redirectTo(request: NextRequest, path: string, params?: Record<string, string>): NextResponse {
  const url = new URL(internalPath(path, "/login"), request.url);
  for (const [key, value] of Object.entries(params || {})) {
    if (value) url.searchParams.set(key, value);
  }
  const response = NextResponse.redirect(url, 303);
  for (const [key, value] of Object.entries(NO_STORE)) response.headers.set(key, value);
  return response;
}

/** Códigos de erro do backend viram um identificador curto e seguro para a URL. */
export function oauthErrorCode(payload: unknown): string {
  const code =
    payload && typeof payload === "object" && "error" in payload
      ? (payload as { error?: { code?: unknown } }).error?.code
      : undefined;
  return typeof code === "string" && /^[A-Z_]{3,40}$/.test(code) ? code.toLowerCase() : "provider_error";
}

export function jsonNoStore(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}
