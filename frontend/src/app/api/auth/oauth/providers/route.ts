import type { NextRequest, NextResponse } from "next/server";

import { createBackendHeaders, fetchBackend, parseBackendJson } from "@/lib/server/auth-bff";
import { isKnownProvider, jsonNoStore } from "@/lib/server/oauth-bff";

export const runtime = "nodejs";

/** Quais botões de login social mostrar: só os provedores configurados no backend. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const backendResponse = await fetchBackend("auth/oauth/providers/", {
      method: "GET",
      headers: createBackendHeaders(request),
    });
    const payload = await parseBackendJson(backendResponse);
    const list = Array.isArray(payload?.providers) ? payload.providers : [];
    const providers = list.filter(
      (item): item is { id: string; name: string } =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as { id?: unknown }).id === "string" &&
        typeof (item as { name?: unknown }).name === "string" &&
        isKnownProvider((item as { id: string }).id),
    );
    return jsonNoStore({ providers: providers.map(({ id, name }) => ({ id, name })) });
  } catch {
    return jsonNoStore({ providers: [] });
  }
}
