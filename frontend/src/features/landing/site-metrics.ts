/**
 * Medição própria das páginas públicas: contagens agregadas no backend do Elo,
 * sem cookie, sem identificador de visitante e sem serviço de terceiros.
 * Puro (sem imports) para rodar em `node --test`.
 */

export type SiteEvent = "view" | "cta_trial" | "cta_checkout" | "signup";

export const SITE_METRICS_URL = "/api/backend/public/metrics/event/";

export interface SiteEventPayload {
  event: SiteEvent;
  path: string;
  width: number;
  internal?: true;
  referrer?: string;
  utm_source?: string;
}

/** Clique em link de cadastro: com `mode=paid` é "assinar sem teste"; o resto é teste. */
export function eventForHref(href: string | null, origin: string): SiteEvent | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== "/register") return null;
  return url.searchParams.get("mode") === "paid" ? "cta_checkout" : "cta_trial";
}

/** Monta o envio. Do endereço de origem vai só o domínio; nunca o caminho ou a busca. */
export function buildPayload(
  event: SiteEvent,
  location: { pathname: string; search: string; origin: string },
  referrer: string,
  width: number,
): SiteEventPayload {
  const payload: SiteEventPayload = { event, path: location.pathname, width: Math.round(width) };
  const utm = new URLSearchParams(location.search).get("utm_source");
  if (utm) payload.utm_source = utm.slice(0, 40);
  if (referrer) {
    try {
      const from = new URL(referrer);
      if (from.origin === location.origin) payload.internal = true;
      else payload.referrer = `${from.protocol}//${from.hostname}/`;
    } catch {
      // Origem ilegível conta como acesso direto.
    }
  }
  return payload;
}

/** Quem pediu para não ser acompanhado não entra nem nas contagens. */
export function optedOut(nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean }): boolean {
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1";
}
