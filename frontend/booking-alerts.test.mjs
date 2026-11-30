import assert from "node:assert/strict";
import test from "node:test";

import { needsConfirmation } from "./src/features/agenda/lib/booking-alerts.ts";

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
