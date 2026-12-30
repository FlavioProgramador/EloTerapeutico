import type { AssistantBriefing, AssistantSuggestion } from "./api";

export const MAX_VISIBLE = 3;

/** O que a pessoa dispensou hoje. Fica no navegador e guarda só as chaves, nunca o texto. */
const KEY = "elo:lia-sugestoes";
const EVENT = "elo:lia-sugestoes";
const TIP_PREFIX = "balao:";

export interface Dismissed {
  /** Dia, clínica e pessoa: mudou qualquer um, a lista recomeça. */
  scope: string;
  keys: string[];
}

export function dismissScope(day: string, organizationId: string, userId: string | number) {
  return `${day}|${organizationId}|${userId}`;
}

export function parseDismissed(raw: string | null, scope: string): string[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as Partial<Dismissed> | null;
    if (data?.scope !== scope || !Array.isArray(data.keys)) return [];
    return data.keys.filter((key): key is string => typeof key === "string");
  } catch {
    return [];
  }
}

/** Fechar o balão não tira a sugestão da tela da Lia. */
export function tipKey(key: string) {
  return `${TIP_PREFIX}${key}`;
}

export function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function dismiss(key: string, scope: string) {
  const keys = parseDismissed(readDismissed(), scope);
  if (!keys.includes(key)) keys.push(key);
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ scope, keys } satisfies Dismissed));
  } catch {
    // Sem armazenamento, a sugestão volta na próxima visita.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Traz de volta as sugestões dispensadas hoje. Os balões fechados continuam fechados. */
export function restoreDismissed(scope: string) {
  const keys = parseDismissed(readDismissed(), scope).filter((key) => key.startsWith(TIP_PREFIX));
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ scope, keys } satisfies Dismissed));
  } catch {
    // Sem armazenamento não havia o que restaurar.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeDismissed(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Na ordem do servidor (prioridade), sem as dispensadas hoje. */
export function pendingSuggestions(all: AssistantSuggestion[], dismissed: string[]) {
  return all.filter((item) => !dismissed.includes(item.key));
}

export function sessionsText(briefing: Pick<AssistantBriefing, "today">): string {
  const { today } = briefing;
  if (today.length === 0) return "Você não tem sessões hoje.";
  const next = today.find((item) => !item.past);
  if (!next) return today.length === 1 ? "Sua sessão de hoje já passou." : `Suas ${today.length} sessões de hoje já passaram.`;
  const total = today.length === 1 ? "1 sessão" : `${today.length} sessões`;
  return `${total} hoje; a próxima é às ${next.time}${next.patient ? ` com ${next.patient}` : ""}.`;
}

/** Fala da abertura: como está o dia e quantas sugestões há. Dispensar não é resolver. */
export function greetingText(briefing: Pick<AssistantBriefing, "today">, pending: number, hidden = 0): string {
  const day = sessionsText(briefing);
  if (pending === 0 && hidden > 0) return `${day} ${hiddenText(hidden)}`;
  if (pending === 0) return `${day} Está tudo em dia por aqui.`;
  const shown = Math.min(pending, MAX_VISIBLE);
  return `${day} Separei ${shown === 1 ? "uma sugestão" : `${shown === 2 ? "duas" : "três"} sugestões`} para agora.`;
}

export function hiddenText(count: number): string {
  return count === 1 ? "Você deixou 1 sugestão para depois." : `Você deixou ${count} sugestões para depois.`;
}
