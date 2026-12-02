import assert from "node:assert/strict";
import test from "node:test";

import { googleCalendarUrl, icsFile, mapsUrl, phoneLabel, phoneUrl, whatsappUrl } from "./src/features/agenda/public/booking-contact.ts";

const event = {
  start: "2026-12-03T14:30:00-03:00",
  minutes: 50,
  title: "Sessão com Lívia Horizonte",
  location: "Rua das Flores, 10; Centro, Rio",
  details: "Clínica Horizonte\nPara mudar, fale com a clínica.",
};

test("WhatsApp só para celular brasileiro", () => {
  assert.equal(whatsappUrl("(21) 98888-7777"), "https://wa.me/5521988887777");
  assert.equal(whatsappUrl("+55 21 98888-7777"), "https://wa.me/5521988887777");
  assert.equal(whatsappUrl("(21) 3888-7777"), "");
  assert.equal(whatsappUrl("123"), "");
  assert.equal(phoneUrl("(21) 3888-7777"), "tel:+552138887777");
  assert.equal(phoneUrl("ramal 12"), "");
  assert.equal(phoneLabel("21988887777"), "(21) 98888-7777");
  assert.equal(phoneLabel("2138887777"), "(21) 3888-7777");
});

test("o mapa recebe o endereço codificado", () => {
  assert.equal(mapsUrl("Rua A, 10 & 12"), "https://www.google.com/maps/search/?api=1&query=Rua%20A%2C%2010%20%26%2012");
  assert.equal(mapsUrl("  "), "");
});

test("o Google Agenda recebe início e fim em UTC", () => {
  const url = new URL(googleCalendarUrl(event));
  assert.equal(url.searchParams.get("dates"), "20261203T173000Z/20261203T182000Z");
  assert.equal(url.searchParams.get("text"), event.title);
  assert.equal(url.searchParams.get("location"), event.location);
});

test("o .ics escapa o texto e usa quebras de linha do padrão", () => {
  const file = icsFile(event, "abc@elo", new Date("2026-12-01T10:00:00Z"));
  const lines = file.split("\r\n");
  assert.ok(lines.includes("DTSTART:20261203T173000Z") && lines.includes("DTEND:20261203T182000Z"));
  assert.ok(lines.includes("LOCATION:Rua das Flores\\, 10\\; Centro\\, Rio"));
  assert.ok(lines.includes("DESCRIPTION:Clínica Horizonte\\nPara mudar\\, fale com a clínica."));
  assert.ok(lines.includes("DTSTAMP:20261201T100000Z") && lines.includes("UID:abc@elo"));
  assert.ok(!file.includes("\n\n") && file.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!icsFile({ ...event, location: "" }, "x").includes("LOCATION"));
});
