import type { NextRequest, NextResponse } from "next/server";

import { MFA_CHALLENGE_COOKIE, OAUTH_FLOW_COOKIE, OAUTH_PENDING_COOKIE } from "@/lib/auth-constants";
import {
  MFA_CHALLENGE_MAX_AGE_SECONDS,
  clearOAuthCookie,
  createBackendHeaders,
  extractTokenPair,
  fetchBackend,
  parseBackendJson,
  readOAuthCookie,
  setAuthCookies,
  setOAuthCookie,
} from "@/lib/server/auth-bff";
import {
  internalPath,
  isKnownProvider,
  OAUTH_PENDING_MAX_AGE_SECONDS,
  oauthErrorCode,
  redirectTo,
} from "@/lib/server/oauth-bff";

export const runtime = "nodejs";

/** Volta ao cadastro mantendo o plano escolhido antes de ir ao provedor. */
function signupPath(next: unknown): string {
  const requested = internalPath(typeof next === "string" ? next : "");
  return requested.startsWith("/register") ? requested : "/register";
}

function withFlowCleared(response: NextResponse): NextResponse {
  clearOAuthCookie(response, OAUTH_FLOW_COOKIE);
  return response;
}

/**
 * Volta do provedor. O backend confere state, troca o code e valida o id_token;
 * aqui só traduzimos o resultado em cookies HttpOnly e num redirecionamento.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await params;
  const search = request.nextUrl.searchParams;
  const flow = readOAuthCookie(request, OAUTH_FLOW_COOKIE);
  const code = search.get("code");
  const state = search.get("state");

  if (!isKnownProvider(provider)) return withFlowCleared(redirectTo(request, "/login", { erro: "provider_unavailable" }));
  // Cancelou no provedor (error=access_denied) ou chegou sem o cookie do início.
  if (search.get("error")) return withFlowCleared(redirectTo(request, "/login", { erro: "cancelado" }));
  if (!flow || !code || !state) return withFlowCleared(redirectTo(request, "/login", { erro: "invalid_flow" }));

  const headers = createBackendHeaders(request);
  headers.set("content-type", "application/json");
  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend(`auth/oauth/${provider}/callback/`, {
      method: "POST",
      headers,
      body: JSON.stringify({ code, state, flow }),
    });
  } catch {
    return withFlowCleared(redirectTo(request, "/login", { erro: "provider_error" }));
  }

  const payload = await parseBackendJson(backendResponse);
  if (!backendResponse.ok || !payload) {
    return withFlowCleared(redirectTo(request, "/login", { erro: oauthErrorCode(payload) }));
  }

  const status = payload.status;
  if (status === "authenticated") {
    const tokens = extractTokenPair(payload);
    if (!tokens) return withFlowCleared(redirectTo(request, "/login", { erro: "provider_error" }));
    const requested = internalPath(typeof payload.next === "string" ? payload.next : "");
    const response = redirectTo(request, "/login", {
      entrada: "social",
      // Quem clicou no cadastro mas já tinha conta segue o destino normal do login.
      next: requested.startsWith("/register") ? "" : requested,
    });
    setAuthCookies(response, tokens);
    clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
    return withFlowCleared(response);
  }

  // Conta com verificação em duas etapas: o provedor não dispensa o código.
  if (status === "mfa_required" && typeof payload.mfa_token === "string") {
    const requested = internalPath(typeof payload.next === "string" ? payload.next : "");
    const response = redirectTo(request, "/login", {
      verificar: "1",
      next: requested.startsWith("/register") ? "" : requested,
    });
    setOAuthCookie(response, MFA_CHALLENGE_COOKIE, payload.mfa_token, MFA_CHALLENGE_MAX_AGE_SECONDS);
    clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
    return withFlowCleared(response);
  }

  const pending = payload.pending;
  if ((status === "link_required" || status === "signup_required") && typeof pending === "string") {
    const response =
      status === "link_required"
        ? redirectTo(request, "/login", { conectar: provider })
        : redirectTo(request, signupPath(payload.next), { social: provider });
    setOAuthCookie(response, OAUTH_PENDING_COOKIE, pending, OAUTH_PENDING_MAX_AGE_SECONDS);
    return withFlowCleared(response);
  }

  return withFlowCleared(redirectTo(request, "/login", { erro: "provider_error" }));
}
