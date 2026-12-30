import test from "node:test";
import assert from "node:assert/strict";

import { dismiss, dismissScope, greetingText, restoreDismissed, tipKey, parseDismissed, pendingSuggestions, readDismissed, sessionsText } from "./src/features/assistant/suggestions.ts";

const memory = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
  },
  dispatchEvent: () => true,
};

const items = ["unconfirmed", "overdue", "birthdays"].map((key) => ({ key, title: `Aniversário hoje: Pessoa Fictícia (${key})` }));

test("'Hoje não' vale só para o dia, a clínica e a pessoa", () => {
  const today = dismissScope("ter 29/12", "clinica-a", 1);
  dismiss("overdue", today);
  dismiss("overdue", today);
  assert.deepEqual(parseDismissed(readDismissed(), today), ["overdue"]);
  for (const other of [["qua 30/12", "clinica-a", 1], ["ter 29/12", "clinica-b", 1], ["ter 29/12", "clinica-a", 2]]) {
    assert.deepEqual(parseDismissed(readDismissed(), dismissScope(...other)), []);
  }
  assert.deepEqual(pendingSuggestions(items, ["overdue"]).map((item) => item.key), ["unconfirmed", "birthdays"]);
});

test("o navegador guarda só a chave, nunca o texto com nome de paciente", () => {
  dismiss("birthdays", dismissScope("ter 29/12", "clinica-a", 1));
  assert.doesNotMatch(readDismissed(), /Fictícia/);
});

test("conteúdo quebrado no navegador não derruba a tela", () => {
  for (const raw of ["{", "null", '{"scope":"x"}', '{"scope":"x","keys":[1,null]}']) {
    assert.deepEqual(parseDismissed(raw, "x"), []);
  }
});

test("a abertura descreve o dia", () => {
  const session = (time, past) => ({ id: 1, time, past, patient: "Pessoa Fictícia", status: "", modality: "" });
  assert.equal(sessionsText({ today: [] }), "Você não tem sessões hoje.");
  assert.equal(sessionsText({ today: [session("09:00", true)] }), "Sua sessão de hoje já passou.");
  assert.equal(sessionsText({ today: [session("09:00", true), session("15:00", false)] }), "2 sessões hoje; a próxima é às 15:00 com Pessoa Fictícia.");
  assert.match(greetingText({ today: [] }, 0), /tudo em dia/);
  assert.match(greetingText({ today: [] }, 1), /uma sugestão /);
  assert.match(greetingText({ today: [] }, 8), /três sugestões/);
});

test("dispensar tudo não vira 'tudo em dia', e dá para trazer de volta", () => {
  const scope = dismissScope("qui 31/12", "clinica-a", 1);
  const alerts = [{ key: "overdue" }, { key: "forms" }];
  dismiss("overdue", scope);
  dismiss("forms", scope);
  dismiss(tipKey("forms"), scope);
  assert.equal(pendingSuggestions(alerts, parseDismissed(readDismissed(), scope)).length, 0);
  const text = greetingText({ today: [] }, 0, 2);
  assert.doesNotMatch(text, /em dia/);
  assert.match(text, /2 sugestões para depois/);

  restoreDismissed(scope);
  assert.equal(pendingSuggestions(alerts, parseDismissed(readDismissed(), scope)).length, 2);
  assert.deepEqual(parseDismissed(readDismissed(), scope), [tipKey("forms")]);
});
