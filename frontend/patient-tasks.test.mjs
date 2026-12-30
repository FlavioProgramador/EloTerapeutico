import assert from "node:assert/strict";
import test from "node:test";

import { taskState } from "./src/features/records/patient-tasks.ts";

const TODAY = "2026-12-30";
const task = { status: "open", due_date: null, done_at: null };

test("a situação da tarefa cabe em uma linha", () => {
  assert.deepEqual(taskState(task, TODAY), { text: "Aguardando o paciente", tone: "open" });
  assert.deepEqual(taskState({ ...task, status: "done", done_at: "2026-12-29T15:00:00Z" }, TODAY), { text: "Feita em 29/12", tone: "done" });
  assert.equal(taskState({ ...task, status: "archived" }, TODAY).tone, "muted");
});

test("o prazo só vence depois do próprio dia", () => {
  assert.equal(taskState({ ...task, due_date: TODAY }, TODAY).tone, "open");
  assert.deepEqual(taskState({ ...task, due_date: "2026-12-29" }, TODAY), { text: "Prazo venceu em 29/12", tone: "late" });
});
