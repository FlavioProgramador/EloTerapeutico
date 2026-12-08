/** Textos do painel de respostas. Puro: testado sem navegador. */

export type ResponseTab = "new" | "reviewed" | "waiting";

export interface ResponseRowLike {
  sent_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  link_expires_at: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
}

/** "hoje, 09:12", "ontem, 18:40" ou "05/12/2026". */
export function whenLabel(value: string, now: Date = new Date()): string {
  const date = new Date(value);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY);
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `hoje, ${time}`;
  if (days === 1) return `ontem, ${time}`;
  return date.toLocaleDateString("pt-BR");
}

/** Linha de apoio de cada envio, conforme a aba. */
export function responseDetail(row: ResponseRowLike, tab: ResponseTab, now: Date = new Date()): string {
  const sent = `enviado ${whenLabel(row.sent_at, now)}`;
  if (tab === "waiting") {
    if (!row.link_expires_at) return `${sent} · link vencido`;
    const expires = new Date(row.link_expires_at);
    return expires.getTime() <= now.getTime()
      ? `${sent} · link vencido`
      : `${sent} · link vale até ${expires.toLocaleDateString("pt-BR")}`;
  }
  const answered = row.submitted_at ? `Respondido ${whenLabel(row.submitted_at, now)}` : "Respondido";
  if (tab === "reviewed" && row.reviewed_at) {
    const who = row.reviewed_by ? ` por ${row.reviewed_by}` : "";
    return `${answered} · revisado${who} ${whenLabel(row.reviewed_at, now)}`;
  }
  return `${answered} · ${sent}`;
}

/** Iniciais para o avatar: "Ana Fictícia" → "AF". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Aba que abre ao clicar num contador da lista. */
export function tabForCounter(counter: "waiting" | "answered", newCount: number | null): ResponseTab {
  if (counter === "waiting") return "waiting";
  return newCount ? "new" : "reviewed";
}
