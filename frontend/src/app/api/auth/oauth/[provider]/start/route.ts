import { NextResponse, type NextRequest } from "next/server";

import { OAUTH_FLOW_COOKIE } from "@/lib/auth-constants";
import {
  createBackendHeaders,
  fetchBackend,
  parseBackendJson,
  setOAuthCookie,
} from "@/lib/server/auth-bff";
import {
  internalPath,
  isKnownProvider,
  OAUTH_FLOW_MAX_AGE_SECONDS,
  oauthErrorCode,
  redirectTo,
} from "@/lib/server/oauth-bff";

export const runtime = "nodejs";

/**
 * Começa o login social: pede ao backend a URL do provedor (com state, nonce e
 * PKCE), guarda o estado assinado em cookie HttpOnly e manda a pessoa ao provedor.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await params;
  const origin = request.nextUrl.searchParams.get("origem") === "cadastro" ? "/register" : "/login";
  if (!isKnownProvider(provider)) return redirectTo(request, origin, { erro: "provider_unavailable" });

  const headers = createBackendHeaders(request);
  headers.set("content-type", "application/json");
  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend(`auth/oauth/${provider}/start/`, {
      method: "POST",
      headers,
      body: JSON.stringify({ next: internalPath(request.nextUrl.searchParams.get("next")) }),
    });
  } catch {
    return redirectTo(request, origin, { erro: "provider_error" });
  }

  const payload = await parseBackendJson(backendResponse);
  const authorizationUrl = payload?.authorization_url;
  const flow = payload?.flow;
  if (!backendResponse.ok || typeof authorizationUrl !== "string" || typeof flow !== "string") {
    return redirectTo(request, origin, { erro: oauthErrorCode(payload) });
  }

  // Só segue para os endereços oficiais dos provedores.
  const target = new URL(authorizationUrl);
  if (
    target.protocol !== "https:" ||
    !["accounts.google.com", "login.microsoftonline.com"].includes(target.hostname)
  ) {
    return redirectTo(request, origin, { erro: "provider_error" });
  }

  const response = NextResponse.redirect(target, 303);
  response.headers.set("cache-control", "no-store");
  setOAuthCookie(response, OAUTH_FLOW_COOKIE, flow, OAUTH_FLOW_MAX_AGE_SECONDS);
  return response;
}
