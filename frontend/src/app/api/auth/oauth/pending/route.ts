import type { NextRequest, NextResponse } from "next/server";

import { OAUTH_PENDING_COOKIE } from "@/lib/auth-constants";
import {
  clearOAuthCookie,
  createBackendHeaders,
  fetchBackend,
  isTrustedRequestOrigin,
  originRejectedResponse,
  parseBackendJson,
  readOAuthCookie,
} from "@/lib/server/auth-bff";
import { jsonNoStore } from "@/lib/server/oauth-bff";

export const runtime = "nodejs";

/** Com quem a pessoa entrou no provedor (para mostrar na tela). Nunca devolve o token. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const pending = readOAuthCookie(request, OAUTH_PENDING_COOKIE);
  if (!pending) return jsonNoStore({ pending: null }, 404);

  const headers = createBackendHeaders(request);
  headers.set("content-type", "application/json");
  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend("auth/oauth/pending/", {
      method: "POST",
      headers,
      body: JSON.stringify({ pending }),
    });
  } catch {
    return jsonNoStore({ error: { code: "GATEWAY_UNAVAILABLE", message: "Serviço indisponível." } }, 503);
  }
  const payload = await parseBackendJson(backendResponse);
  if (!backendResponse.ok || !payload) {
    const response = jsonNoStore({ pending: null }, 404);
    clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
    return response;
  }
  return jsonNoStore({
    kind: payload.kind,
    provider: payload.provider,
    provider_name: payload.provider_name,
    email: payload.email,
    full_name: payload.full_name,
  });
}

/** "Usar outra conta": descarta a identidade pendente. */
export async function DELETE(request: NextRequest): Promise<NextResponse> {
  if (!isTrustedRequestOrigin(request)) return originRejectedResponse();
  const response = jsonNoStore({ ok: true });
  clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
  return response;
}
