"use client";

import { useEffect } from "react";

import { buildPayload, eventForHref, optedOut, SITE_METRICS_URL, type SiteEvent } from "../site-metrics";

/** Envia um evento sem esperar resposta e sem cookie. Falha em silêncio. */
export function sendSiteEvent(event: SiteEvent) {
  if (typeof window === "undefined" || optedOut(navigator as Navigator & { globalPrivacyControl?: boolean })) return;
  const body = JSON.stringify(buildPayload(event, window.location, document.referrer, window.innerWidth));
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.(SITE_METRICS_URL, blob)) return;
  } catch {
    // segue para o fetch
  }
  void fetch(SITE_METRICS_URL, {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
    credentials: "omit",
    keepalive: true,
  }).catch(() => undefined);
}

// O modo estrito do React monta o efeito duas vezes no desenvolvimento.
let lastView = { path: "", at: 0 };

/** Conta a visita da página e os cliques nos botões de cadastro. */
export function SiteMetrics() {
  useEffect(() => {
    const now = Date.now();
    if (lastView.path !== window.location.pathname || now - lastView.at > 1000) {
      lastView = { path: window.location.pathname, at: now };
      sendSiteEvent("view");
    }
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const kind = eventForHref(link?.getAttribute("href") ?? null, window.location.origin);
      if (kind) sendSiteEvent(kind);
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  return null;
}
