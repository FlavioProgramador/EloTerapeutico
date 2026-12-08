import test from "node:test";
import assert from "node:assert/strict";

import { costLabel, failureLabel, limitShare, numberLabel } from "./src/features/assistant/usage-format.ts";

test("custo nulo mostra traço", () => {
  assert.equal(costLabel(null, "USD"), "—");
});

test("custo pequeno mantém quatro casas", () => {
  assert.match(costLabel("0.0042", "USD"), /0,0042/);
  assert.match(costLabel("1.5", "BRL"), /1,50/);
});

test("moeda inválida não quebra", () => {
  assert.equal(costLabel("2", "XX"), "2.00 XX");
});

test("limite fica entre 0 e 100", () => {
  assert.equal(limitShare(15, 30), 50);
  assert.equal(limitShare(45, 30), 100);
  assert.equal(limitShare(3, 0), 0);
});

test("falhas viram frases legíveis", () => {
  assert.match(failureLabel("rate_limited", ""), /esperar/);
  assert.match(failureLabel("failed", "http_500"), /erro 500/);
  assert.match(failureLabel("failed", "sem_resposta"), /a tempo/);
  assert.match(failureLabel("failed", "outra"), /Falha/);
});

test("números no formato brasileiro", () => {
  assert.equal(numberLabel(12345), "12.345");
});
