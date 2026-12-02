import assert from "node:assert/strict";
import test from "node:test";

import { addDays, balancedRows, byPeriod, headline, monogram, spokenHour, weekLabel, weekOf } from "./src/features/agenda/public/booking-view.ts";

test("a semana tem sempre 7 dias, mesmo virando o mês e o ano", () => {
  const week = weekOf("2026-12-29");
  assert.deepEqual(week.map((day) => day.number), [29, 30, 31, 1, 2, 3, 4]);
  assert.equal(week[3].key, "2027-01-01");
  assert.equal(week[0].short, "ter");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
});

test("o rótulo da semana cita os dois meses só quando muda", () => {
  assert.equal(weekLabel("2026-12-01"), "1 a 7 de dezembro");
  assert.equal(weekLabel("2026-11-29"), "29 de novembro a 5 de dezembro");
});

test("as linhas de horários ficam cheias", () => {
  for (let total = 1; total <= 30; total += 1) {
    const rows = balancedRows(Array.from({ length: total }, (_, i) => i), 4);
    const sizes = rows.map((row) => row.length);
    assert.deepEqual(rows.flat(), Array.from({ length: total }, (_, i) => i));
    assert.ok(Math.max(...sizes) <= 4 && Math.max(...sizes) - Math.min(...sizes) <= 1, `${total}: ${sizes}`);
  }
  assert.deepEqual(balancedRows([], 4), []);
});

test("horários separados por período, sem período vazio", () => {
  const groups = byPeriod(["2026-12-02T11:30:00", "2026-12-02T12:00:00", "2026-12-02T18:00:00"]);
  assert.deepEqual(groups.map((group) => [group.name, group.slots.length]), [["Manhã", 1], ["Tarde", 1], ["Noite", 1]]);
  assert.deepEqual(byPeriod(["2026-12-02T09:00:00"]).map((group) => group.name), ["Manhã"]);
});

test("o selo usa a letra do nome da clínica", () => {
  const names = ["Clínica Horizonte", "Consultório Ana", "Clínica de Psicologia", "Espaço Elo", ""];
  assert.deepEqual(names.map(monogram), ["H", "A", "C", "E", "A"]);
});

test("o título acompanha a escolha", () => {
  assert.deepEqual(headline(""), ["Quando", "fica bom?"]);
  assert.deepEqual(headline("2026-12-02T14:00:00"), ["Quarta,", "às 14h."]);
  assert.deepEqual(headline("2026-12-02T01:30:00"), ["Quarta,", "à 1h30."]);
  assert.deepEqual(headline("2026-12-02T14:00:00", "confirmed"), ["Sessão", "confirmada."]);
  assert.deepEqual(headline("2026-12-02T14:00:00", "pending"), ["Pedido", "enviado."]);
  assert.equal(spokenHour("2026-12-02T09:05:00"), "9h05");
});
