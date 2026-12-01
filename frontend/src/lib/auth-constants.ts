export const AUTH_ACCESS_COOKIE = "elo_access";
export const AUTH_REFRESH_COOKIE = "elo_refresh";
export const AUTH_CSRF_COOKIE = "elo_csrf";
/** Estado assinado do login com Google/Microsoft enquanto a pessoa está no provedor. */
export const OAUTH_FLOW_COOKIE = "elo_oauth_flow";
/** Identidade do provedor aguardando senha (vincular) ou cadastro. */
export const OAUTH_PENDING_COOKIE = "elo_oauth_pending";
/** Desafio da verificação em duas etapas entre a senha e o código. */
export const MFA_CHALLENGE_COOKIE = "elo_mfa";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isUnsafeHttpMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase());
}

export function isBlockedAuthProxyPath(path: string): boolean {
  const normalized = path.replace(/^\/+|\/+$/g, "").toLowerCase();
  return new Set([
    "auth/login",
    "auth/logout",
    "auth/logout-all",
    "auth/token/refresh",
    "auth/login/mfa",
  ]).has(normalized) || normalized.startsWith("auth/oauth/");
}
