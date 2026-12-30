import { NextResponse, type NextRequest } from "next/server";

import { shouldUseSecureCookies } from "@/lib/server/auth-bff-policy";
import {
  createBackendHeaders,
  fetchBackend,
  gatewayUnavailableResponse,
  isTrustedRequestOrigin,
  originRejectedResponse,
  parseBackendJson,
} from "@/lib/server/auth-bff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Portal do paciente. A sessão vive só num cookie httpOnly: o JavaScript da
 * página nunca vê o token, e este handler o repassa ao Django no cabeçalho
 * X-Portal-Session. Não usa a sessão da equipe (cookies e CSRF do BFF).
 */
const PORTAL_COOKIE = "elo_portal";
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const ROUTES: Record<string, { method: "GET" | "POST"; backend: string; session: boolean }> = {
  "request-link": { method: "POST", backend: "public/communications/portal/request-link", session: false },
  exchange: { method: "POST", backend: "public/communications/portal/exchange", session: false },
  me: { method: "GET", backend: "public/communications/portal/me", session: true },
  action: { method: "POST", backend: "public/communications/portal/action", session: true },
  task: { method: "POST", backend: "public/communications/portal/task", session: true },
  slots: { method: "POST", backend: "public/communications/portal/slots", session: true },
  book: { method: "POST", backend: "public/communications/portal/book", session: true },
  logout: { method: "POST", backend: "public/communications/portal/logout", session: true },
};

type RouteContext = { params: Promise<{ op: string }> };

function noStore(response: NextResponse): NextResponse {
  response.headers.set("cache-control", "no-store");
  response.headers.set("x-content-type-options", "nosniff");
  return response;
}

function clearPortalCookie(response: NextResponse): void {
  response.cookies.set(PORTAL_COOKIE, "", {
    httpOnly: true,
    secure: shouldUseSecureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
}

async function handle(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const { op } = await context.params;
  const route = ROUTES[op];
  if (!route || route.method !== request.method) {
    return noStore(NextResponse.json({ detail: "Não encontrado." }, { status: 404 }));
  }
  if (!isTrustedRequestOrigin(request)) return originRejectedResponse();

  const headers = createBackendHeaders(request);
  headers.set("content-type", "application/json");
  if (route.session) {
    const session = request.cookies.get(PORTAL_COOKIE)?.value;
    if (!session) {
      return noStore(NextResponse.json({ code: "portal_session_invalid", detail: "Entre pelo link no e-mail." }, { status: 401 }));
    }
    headers.set("x-portal-session", session);
  }

  let body: string | undefined;
  if (route.method === "POST") {
    const text = await request.text();
    // Cabe o comentário de uma tarefa (2.000 letras, com acentos e escapes).
    if (text.length > 16_384) {
      return noStore(NextResponse.json({ detail: "Pedido grande demais." }, { status: 413 }));
    }
    body = text || "{}";
  }

  try {
    const backend = await fetchBackend(`${route.backend}/`, { method: route.method, headers, body });
    const payload = backend.status === 204 ? null : await parseBackendJson(backend);

    if (op === "exchange") {
      if (!backend.ok || !payload || typeof payload.session !== "string") {
        return noStore(NextResponse.json(payload ?? { detail: "Link de acesso inválido." }, { status: backend.ok ? 502 : backend.status }));
      }
      const response = noStore(NextResponse.json({ ok: true }));
      response.cookies.set(PORTAL_COOKIE, payload.session, {
        httpOnly: true,
        secure: shouldUseSecureCookies(),
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
      return response;
    }

    const response = noStore(
      backend.status === 204
        ? new NextResponse(null, { status: 204 })
        : NextResponse.json(payload ?? {}, { status: backend.status }),
    );
    // Sessão vencida ou encerrada: o cookie não serve mais.
    if (op === "logout" || backend.status === 401) clearPortalCookie(response);
    return response;
  } catch (error: unknown) {
    return gatewayUnavailableResponse(request, error);
  }
}

export const GET = handle;
export const POST = handle;
