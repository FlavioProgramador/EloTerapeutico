import { NextResponse, type NextRequest } from "next/server";

import { MFA_CHALLENGE_COOKIE } from "@/lib/auth-constants";
import {
  MFA_CHALLENGE_MAX_AGE_SECONDS,
  createBackendHeaders,
  extractTokenPair,
  fetchBackend,
  gatewayUnavailableResponse,
  isTrustedRequestOrigin,
  originRejectedResponse,
  mfaChallengeFrom,
  readRequestBody,
  parseBackendJson,
  setAuthCookies,
  setOAuthCookie,
  withoutTokenFields,
} from "@/lib/server/auth-bff";

export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isTrustedRequestOrigin(request)) return originRejectedResponse();

  const read = await readRequestBody(request);
  if ("response" in read) return read.response;
  const headers = createBackendHeaders(request);
  headers.delete("content-length");

  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend("auth/login/", {
      method: "POST",
      headers,
      body: read.body,
    });
  } catch (error: unknown) {
    return gatewayUnavailableResponse(request, error);
  }

  const payload = await parseBackendJson(backendResponse);
  if (!payload) {
    return gatewayUnavailableResponse(
      request,
      new Error("INVALID_AUTH_UPSTREAM_RESPONSE"),
    );
  }

  if (!backendResponse.ok) {
    return NextResponse.json(payload, {
      status: backendResponse.status,
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  // Senha certa com verificação em duas etapas ativa: guarda o desafio em
  // cookie HttpOnly e pede o código, sem sessão ainda.
  const challenge = mfaChallengeFrom(payload);
  if (challenge) {
    const response = NextResponse.json(
      { mfa_required: true },
      { status: 200, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
    );
    setOAuthCookie(response, MFA_CHALLENGE_COOKIE, challenge, MFA_CHALLENGE_MAX_AGE_SECONDS);
    return response;
  }

  const tokens = extractTokenPair(payload);
  if (!tokens) {
    return gatewayUnavailableResponse(
      request,
      new Error("AUTH_TOKENS_MISSING_FROM_UPSTREAM"),
    );
  }

  const response = NextResponse.json(withoutTokenFields(payload), {
    status: backendResponse.status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
  setAuthCookies(response, tokens);
  return response;
}
