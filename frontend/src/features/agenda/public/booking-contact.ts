/** Contato da clínica e "salvar na agenda" da página pública. Sem React. */

export interface ClinicContact {
  phone: string;
  address: string;
}

export interface CalendarEvent {
  start: string;
  minutes: number;
  title: string;
  location: string;
  details: string;
}

const digits = (value: string) => value.replace(/\D/g, "");

/** Número brasileiro com DDD, sem o 55. Outro formato não vira link. */
function national(phone: string): string {
  const value = digits(phone).replace(/^55(?=\d{10,11}$)/, "");
  return /^\d{10,11}$/.test(value) ? value : "";
}

/** Celular (DDD + 9 + 8 números) pode ter WhatsApp; fixo, não. */
export function whatsappUrl(phone: string): string {
  const value = national(phone);
  return value.length === 11 && value[2] === "9" ? `https://wa.me/55${value}` : "";
}

export function phoneUrl(phone: string): string {
  const value = national(phone);
  return value ? `tel:+55${value}` : "";
}

export function phoneLabel(phone: string): string {
  const value = national(phone);
  if (!value) return phone.trim();
  const cut = value.length - 4;
  return `(${value.slice(0, 2)}) ${value.slice(2, cut)}-${value.slice(cut)}`;
}

export function mapsUrl(address: string): string {
  return address.trim() ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}` : "";
}

/** 2026-12-03T17:30:00Z -> 20261203T173000Z */
function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function range(event: CalendarEvent): [Date, Date] {
  const start = new Date(event.start);
  return [start, new Date(start.getTime() + event.minutes * 60_000)];
}

export function googleCalendarUrl(event: CalendarEvent): string {
  const [start, end] = range(event);
  const query = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${stamp(start)}/${stamp(end)}`,
    details: event.details,
    location: event.location,
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

/** Texto de iCalendar: barra, vírgula, ponto e vírgula e quebra de linha precisam de escape. */
function icsText(value: string): string {
  return value.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\r?\n/g, "\\n");
}

/** Arquivo .ics que Apple, Outlook e o próprio Google abrem. */
export function icsFile(event: CalendarEvent, uid: string, now = new Date()): string {
  const [start, end] = range(event);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Elo Terapeutico//Agendamento//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(event.title)}`,
    `DESCRIPTION:${icsText(event.details)}`,
    ...(event.location ? [`LOCATION:${icsText(event.location)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
