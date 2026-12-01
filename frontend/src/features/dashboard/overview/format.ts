/** Formatação compartilhada pelas visões gerais (consultório e recepção). */

export const longDate = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
export const shortTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
export const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const percent = (value: number) => `${Math.round(value * 100)}%`;

export function greeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}
