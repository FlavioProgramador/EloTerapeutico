import type { NextRequest, NextResponse } from "next/server";

import { MFA_CHALLENGE_COOKIE, OAUTH_PENDING_COOKIE } from "@/lib/auth-constants";
import {
  MFA_CHALLENGE_MAX_AGE_SECONDS,
  clearOAuthCookie,
  createBackendHeaders,
  extractTokenPair,
  fetchBackend,
  gatewayUnavailableResponse,
  isTrustedRequestOrigin,
  originRejectedResponse,
  parseBackendJson,
  readOAuthCookie,
  readRequestBody,
  setAuthCookies,
  setOAuthCookie,
  withoutTokenFields,
} from "@/lib/server/auth-bff";
import { jsonNoStore } from "@/lib/server/oauth-bff";

export const runtime = "nodejs";

/** Conecta Google/Microsoft a uma conta que já existe, depois de confirmar a senha. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isTrustedRequestOrigin(request)) return originRejectedResponse();
  const pending = readOAuthCookie(request, OAUTH_PENDING_COOKIE);
  if (!pending) {
    return jsonNoStore(
      { error: { code: "INVALID_PENDING", message: "O pedido expirou. Entre com o provedor de novo." } },
      400,
    );
  }

  const read = await readRequestBody(request);
  if ("response" in read) return read.response;
  let password = "";
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(read.body) || "{}");
    if (body && typeof body === "object" && typeof (body as { password?: unknown }).password === "string") {
      password = (body as { password: string }).password;
    }
  } catch {
    password = "";
  }

  const headers = createBackendHeaders(request);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend("auth/oauth/link/", {
      method: "POST",
      headers,
      body: JSON.stringify({ pending, password }),
    });
  } catch (error: unknown) {
    return gatewayUnavailableResponse(request, error);
  }

  const payload = await parseBackendJson(backendResponse);
  if (!payload) return gatewayUnavailableResponse(request, new Error("INVALID_OAUTH_LINK_UPSTREAM_RESPONSE"));
  if (!backendResponse.ok) return jsonNoStore(payload, backendResponse.status);

  if (payload.status === "mfa_required" && typeof payload.mfa_token === "string") {
    const response = jsonNoStore({ mfa_required: true });
    setOAuthCookie(response, MFA_CHALLENGE_COOKIE, payload.mfa_token, MFA_CHALLENGE_MAX_AGE_SECONDS);
    clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
    return response;
  }

  const tokens = extractTokenPair(payload);
  if (!tokens) return gatewayUnavailableResponse(request, new Error("OAUTH_LINK_TOKENS_MISSING"));
  const response = jsonNoStore(withoutTokenFields(payload));
  setAuthCookies(response, tokens);
  clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
  return response;
}
