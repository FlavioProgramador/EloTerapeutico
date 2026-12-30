/** Horários livres do portal agrupados por dia. Sem React. */

import { isoDate, weekOf } from "../agenda/public/booking-view.ts";

export interface SlotDay {
  key: string;
  label: string;
  short: string;
  number: number;
  slots: string[];
}

function weekday(key: string) {
  const [{ short, number }] = weekOf(key);
  return { short, number };
}

export function slotsByDay(slots: string[]): SlotDay[] {
  const days = new Map<string, string[]>();
  for (const slot of slots) {
    const key = isoDate(new Date(slot));
    days.set(key, [...(days.get(key) ?? []), slot]);
  }
  return Array.from(days, ([key, items]) => {
    const label = new Date(`${key}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    return { key, label: label.charAt(0).toUpperCase() + label.slice(1), ...weekday(key), slots: items };
  });
}
