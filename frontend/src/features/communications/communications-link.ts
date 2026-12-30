/** Abas que outras telas abrem por endereço (?aba=historico&status=failed). */
export type LinkedTab = "history" | "automations";

export interface CommunicationsLink {
  /** Vazio quando o endereço não pede aba. */
  id: string;
  tab: LinkedTab | null;
  status: string;
}

const TABS: Record<string, LinkedTab> = { historico: "history", automacoes: "automations" };

export function communicationsLink(params: { get: (key: string) => string | null }): CommunicationsLink {
  const wanted = params.get("aba") ?? "";
  const tab = TABS[wanted] ?? null;
  if (!tab) return { id: "", tab: null, status: "" };
  const status = tab === "history" ? (params.get("status") ?? "") : "";
  return { id: `${wanted}|${status}`, tab, status };
}
