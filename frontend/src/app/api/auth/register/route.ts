import { NextResponse, type NextRequest } from "next/server";

import { OAUTH_PENDING_COOKIE } from "@/lib/auth-constants";
import {
  clearOAuthCookie,
  createBackendHeaders,
  extractTokenPair,
  fetchBackend,
  gatewayUnavailableResponse,
  isTrustedRequestOrigin,
  originRejectedResponse,
  readRequestBody,
  parseBackendJson,
  readOAuthCookie,
  setAuthCookies,
  withoutTokenFields,
} from "@/lib/server/auth-bff";

export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isTrustedRequestOrigin(request)) return originRejectedResponse();

  const read = await readRequestBody(request);
  if ("response" in read) return read.response;
  const headers = createBackendHeaders(request);
  headers.delete("content-length");

  // O token do cadastro com Google/Microsoft só sai do cookie HttpOnly; um
  // valor vindo do navegador é descartado.
  let body: BodyInit = read.body;
  const usesSocialSignup = (() => {
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(read.body) || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
      const payload = parsed as Record<string, unknown>;
      const wantsSocial = payload.social === true;
      delete payload.social;
      delete payload.social_signup;
      const pending = wantsSocial ? readOAuthCookie(request, OAUTH_PENDING_COOKIE) : null;
      if (pending) payload.social_signup = pending;
      body = JSON.stringify(payload);
      headers.set("content-type", "application/json");
      return Boolean(pending);
    } catch {
      return false;
    }
  })();

  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend("auth/register/", {
      method: "POST",
      headers,
      body,
    });
  } catch (error: unknown) {
    return gatewayUnavailableResponse(request, error);
  }

  const payload = await parseBackendJson(backendResponse);
  if (!payload) {
    return gatewayUnavailableResponse(
      request,
      new Error("INVALID_REGISTER_UPSTREAM_RESPONSE"),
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

  const tokens = extractTokenPair(payload);
  if (!tokens) {
    return gatewayUnavailableResponse(
      request,
      new Error("REGISTER_TOKENS_MISSING_FROM_UPSTREAM"),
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
  if (usesSocialSignup) clearOAuthCookie(response, OAUTH_PENDING_COOKIE);
  return response;
}
