import assert from "node:assert/strict";
import test from "node:test";

import { needsConfirmation, skippedOccurrencesNotice } from "./src/features/agenda/lib/booking-alerts.ts";
import { getPublicErrorMessage } from "./src/lib/errors/public-error.ts";

const errorWith = (data) => ({ response: { data } });

test("alerta confirmável devolve o texto, com ou sem envelope", () => {
  const details = { start_time: ["Cai em feriado."], confirmation: ["required"] };
  assert.equal(needsConfirmation(errorWith({ error: { details } })), "Cai em feriado.");
  assert.equal(needsConfirmation(errorWith(details)), "Cai em feriado.");
});

test("bloqueio, erro comum e falha de rede não pedem confirmação", () => {
  assert.equal(needsConfirmation(errorWith({ start_time: ["Bloqueio de agenda."] })), null);
  assert.equal(needsConfirmation(new Error("rede")), null);
  assert.equal(needsConfirmation(null), null);
});

test("série criada com datas de fora diz quais e por quê", () => {
  const skipped = [
    { date: "2027-01-07", reason: "working_hours" },
    { date: "2027-01-11", reason: "conflict" },
    { date: "2027-01-14", reason: "working_hours" },
  ];
  assert.equal(
    skippedOccurrencesNotice(skipped),
    "Sem sessão em horário ocupado: 11/01/2027; fora do expediente: 07/01/2027, 14/01/2027.",
  );
  assert.equal(skippedOccurrencesNotice([]), null);
  assert.equal(skippedOccurrencesNotice(undefined), null);
});

test("recusa por expediente chega à tela com as datas", () => {
  const dates = ["07", "14", "21", "28"].map((day) => `${day}/01/2027 (13:00–18:00)`);
  const message = `A série tem datas fora do expediente: ${dates.join(", ")}, 04/02/2027 (13:00–18:00) e mais 360.`;
  assert.equal(getPublicErrorMessage(errorWith({ error: { details: { start_time: [message] } } })), `Início: ${message}`);
});
