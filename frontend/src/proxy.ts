import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import {
  AUTH_ACCESS_COOKIE,
  AUTH_REFRESH_COOKIE,
} from "@/lib/auth-constants";
import { buildPageCsp, createNonce } from "@/lib/security/csp";

/**
 * Segue para a página com um nonce novo. O Next lê o nonce do cabeçalho
 * Content-Security-Policy da requisição e o aplica aos próprios scripts; o
 * layout raiz lê `x-nonce` para os scripts inline de bibliotecas (next-themes).
 */
function nextWithCsp(request: NextRequest) {
  const nonce = createNonce();
  const csp = buildPageCsp({
    nonce,
    isDevelopment: process.env.NODE_ENV === "development",
    liveKitUrl: process.env.LIVEKIT_URL,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(
    request.cookies.get(AUTH_ACCESS_COOKIE)?.value ||
      request.cookies.get(AUTH_REFRESH_COOKIE)?.value,
  );

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/static") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.includes(".")
  ) {
    // Sem regra de sessão para arquivos, mas com CSP: um caminho de página com
    // ponto (um token, por exemplo) também cai aqui e não pode ficar sem política.
    return nextWithCsp(request);
  }

  const isDashboardRoute =
    pathname.startsWith("/dashboard") || pathname === "/dashboard";
  const isCheckoutRoute =
    pathname.startsWith("/checkout") || pathname.startsWith("/billing");
  const isOnboardingRoute = pathname.startsWith("/onboarding");
  const isSupportRoute = pathname === "/suporte" || pathname.startsWith("/suporte/");
  const isProtectedRoute =
    isDashboardRoute || isCheckoutRoute || isOnboardingRoute || isSupportRoute;

  if (!hasSession && isProtectedRoute) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  // Este proxy (antigo middleware) melhora apenas a navegação. Validade da sessão, role,
  // tenant, assinatura e object-level permissions são confirmados pelo backend.
  return nextWithCsp(request);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
