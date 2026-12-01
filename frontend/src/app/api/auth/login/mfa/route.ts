import type { NextRequest, NextResponse } from "next/server";

import { MFA_CHALLENGE_COOKIE } from "@/lib/auth-constants";
import {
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
  withoutTokenFields,
} from "@/lib/server/auth-bff";
import { jsonNoStore } from "@/lib/server/oauth-bff";

export const runtime = "nodejs";

/** Segunda etapa do login: troca o desafio (cookie HttpOnly) + código por sessão. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isTrustedRequestOrigin(request)) return originRejectedResponse();
  const challenge = readOAuthCookie(request, MFA_CHALLENGE_COOKIE);
  if (!challenge) {
    return jsonNoStore(
      { error: { code: "INVALID_CHALLENGE", message: "A verificação expirou. Entre de novo." } },
      400,
    );
  }

  const read = await readRequestBody(request);
  if ("response" in read) return read.response;
  let code = "";
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(read.body) || "{}");
    if (body && typeof body === "object" && typeof (body as { code?: unknown }).code === "string") {
      code = (body as { code: string }).code.slice(0, 32);
    }
  } catch {
    code = "";
  }

  const headers = createBackendHeaders(request);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend("auth/login/mfa/", {
      method: "POST",
      headers,
      body: JSON.stringify({ mfa_token: challenge, code }),
    });
  } catch (error: unknown) {
    return gatewayUnavailableResponse(request, error);
  }

  const payload = await parseBackendJson(backendResponse);
  if (!payload) return gatewayUnavailableResponse(request, new Error("INVALID_MFA_UPSTREAM_RESPONSE"));
  if (!backendResponse.ok) {
    const response = jsonNoStore(payload, backendResponse.status);
    const code = (payload.error as { code?: unknown } | undefined)?.code;
    if (code === "INVALID_CHALLENGE" || code === "ACCOUNT_UNAVAILABLE") clearOAuthCookie(response, MFA_CHALLENGE_COOKIE);
    return response;
  }

  const tokens = extractTokenPair(payload);
  if (!tokens) return gatewayUnavailableResponse(request, new Error("MFA_TOKENS_MISSING"));
  const response = jsonNoStore(withoutTokenFields(payload));
  setAuthCookies(response, tokens);
  clearOAuthCookie(response, MFA_CHALLENGE_COOKIE);
  return response;
}
