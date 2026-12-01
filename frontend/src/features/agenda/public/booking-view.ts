/** O que a página de agendamento mostra: semana, períodos e título. Sem React. */

const WEEKDAY = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

// Meio-dia evita que o horário de verão troque o dia.
const atNoon = (day: string) => new Date(`${day}T12:00:00`);

export function isoDate(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

export function addDays(value: string, days: number): string {
  const date = atNoon(value);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

/** Os 7 dias, com e sem vaga: a semana fica sempre do mesmo tamanho. */
export function weekOf(start: string) {
  return Array.from({ length: 7 }, (_, offset) => {
    const key = addDays(start, offset);
    const date = atNoon(key);
    return { key, number: date.getDate(), short: SHORT[date.getDay()] };
  });
}

/** "1 a 7 de dezembro" ou "29 de novembro a 5 de dezembro". */
export function weekLabel(start: string): string {
  const first = atNoon(start);
  const last = atNoon(addDays(start, 6));
  const month = (date: Date) => date.toLocaleDateString("pt-BR", { month: "long" });
  return first.getMonth() === last.getMonth()
    ? `${first.getDate()} a ${last.getDate()} de ${month(last)}`
    : `${first.getDate()} de ${month(first)} a ${last.getDate()} de ${month(last)}`;
}

/** Linhas sempre cheias: a diferença entre elas nunca passa de um horário. */
export function balancedRows<T>(items: T[], perRow: number): T[][] {
  const count = Math.ceil(items.length / perRow);
  const base = Math.floor(items.length / count);
  const extra = items.length % count;
  const rows: T[][] = [];
  let start = 0;
  for (let row = 0; row < count; row += 1) {
    const size = base + (row < extra ? 1 : 0);
    rows.push(items.slice(start, start + size));
    start += size;
  }
  return rows;
}

export function byPeriod(slots: string[]) {
  const groups: Array<{ name: string; slots: string[] }> = [
    { name: "Manhã", slots: [] },
    { name: "Tarde", slots: [] },
    { name: "Noite", slots: [] },
  ];
  for (const slot of slots) {
    const hour = new Date(slot).getHours();
    groups[hour < 12 ? 0 : hour < 18 ? 1 : 2].slots.push(slot);
  }
  return groups.filter((group) => group.slots.length > 0);
}

/** "14h" ou "9h30". */
export function spokenHour(slot: string): string {
  const date = new Date(slot);
  const minutes = date.getMinutes();
  return `${date.getHours()}h${minutes ? String(minutes).padStart(2, "0") : ""}`;
}

/** Letra do selo quando não há logo: a do nome, sem o "Clínica" que quase todas têm. */
export function monogram(name: string): string {
  const short = name.trim().replace(/^(cl[ií]nica|consult[óo]rio)\s+(?!d[aeo]s?\s)/i, "");
  return (Array.from(short)[0] ?? "A").toUpperCase();
}

/** O título responde à escolha da pessoa. */
export function headline(slot: string, done?: "pending" | "confirmed" | null): [string, string] {
  if (done) return done === "confirmed" ? ["Sessão", "confirmada."] : ["Pedido", "enviado."];
  if (!slot) return ["Quando", "fica bom?"];
  const hour = spokenHour(slot);
  return [`${WEEKDAY[new Date(slot).getDay()]},`, `${/^1h/.test(hour) ? "à" : "às"} ${hour}.`];
}
