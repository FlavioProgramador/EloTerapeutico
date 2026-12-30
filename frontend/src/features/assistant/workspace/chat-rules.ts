import type { AssistantAction, AssistantMessage } from "../api";

export interface ChatEntry extends AssistantMessage {
  seconds?: number;
  id?: number;
  actions?: AssistantAction[];
  /** Ainda chegando em pedaços. */
  streaming?: boolean;
}

/** Mesmo limite do servidor, que ignora o excedente. */
export const MAX_MESSAGE_CHARS = 6000;

export function thinkingSteps(usingData: boolean, live: string[]) {
  return [
    "Lendo o pedido",
    "Removendo dados pessoais",
    ...(live.length ? live : usingData ? ["Consultando os dados do consultório"] : []),
    "Escrevendo a resposta",
  ];
}

const TOKEN = /\[P(\d{1,4})\]/g;

/** Troca [Pn] pelos nomes que esta pessoa pode ver e esconde um marcador
 * cortado no fim (o resto chega no próximo pedaço). */
export function withNames(text: string, names: Record<string, string>, streaming = false) {
  const named = text.replace(TOKEN, (match, number: string) => names[`P${number}`] ?? match);
  return streaming ? named.replace(/\[P?\d*$/, "") : named;
}

export function formatSeconds(value: number) {
  return `${value.toFixed(1).replace(".", ",")}s`;
}
