import test from "node:test";
import assert from "node:assert/strict";

import { markedRows, registeredText, registerOutcomes, sessionProgress, sessionRows, toggleOutcome, withRegistered } from "./src/features/assistant/session-outcomes.ts";

const rows = sessionRows([
  { id: 1, label: "Pessoa Fictícia Um", outcome: "completed" },
  { id: 2, label: "Pessoa Fictícia Dois", outcome: null },
  { id: 3, label: "Pessoa Fictícia Três", outcome: "missed" },
  { id: "x", label: "inválida" },
  null,
]);

test("ignora linhas inválidas e desfecho desconhecido", () => {
  assert.equal(rows.length, 3);
  assert.equal(sessionRows([{ id: 4, outcome: "cancelled" }])[0].outcome, null);
  assert.deepEqual(sessionRows(undefined), []);
});

test("só as marcadas são registradas, cada uma na rota da agenda", async () => {
  const calls = [];
  const result = await registerOutcomes(rows, async (id, route) => calls.push([id, route]), String);
  assert.deepEqual(calls, [[1, "complete"], [3, "mark-no-show"]]);
  assert.deepEqual(result, { done: [1, 3], failures: [] });
});

test("uma falha não interrompe as outras e volta com o motivo", async () => {
  const result = await registerOutcomes(
    rows,
    async (id) => {
      if (id === 1) throw new Error("sem permissão");
    },
    (error) => error.message,
  );
  assert.deepEqual(result.done, [3]);
  assert.deepEqual(result.failures, [{ id: 1, label: "Pessoa Fictícia Um", reason: "sem permissão" }]);
});

test("clicar de novo deixa a sessão em branco", () => {
  const cleared = toggleOutcome(rows, 1, "completed");
  assert.equal(markedRows(cleared).length, 1);
  assert.equal(toggleOutcome(cleared, 1, "missed")[0].outcome, "missed");
  assert.equal(registeredText(1), "1 sessão registrada.");
  assert.equal(registeredText(3), "3 sessões registradas.");
});

test("o que já foi registrado não é enviado de novo e vai para o histórico", () => {
  const partial = withRegistered(rows, [3]);
  assert.deepEqual(markedRows(partial).map((row) => row.id), [1]);
  assert.deepEqual(sessionProgress(partial), { outcomes: { 1: "completed", 3: "missed" }, registered: [3] });
  assert.equal(sessionRows(partial)[2].registered, true);
});
