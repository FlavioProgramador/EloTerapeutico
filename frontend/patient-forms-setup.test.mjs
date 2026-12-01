import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { emptyAnswer, scalePoints } from "./src/features/communications/public/public-form-rules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("zero e falso são respostas; vazio não é", () => {
  for (const value of [0, false, "a", ["x"]]) assert.equal(emptyAnswer(value), false);
  for (const value of [undefined, null, "", []]) assert.equal(emptyAnswer(value), true);
});

test("a escala vira pontos sem perder o mínimo nem o máximo", () => {
  assert.deepEqual(scalePoints({ min: 0, max: 3 }), [0, 1, 2, 3]);
  assert.deepEqual(scalePoints({ min: 0, max: 0.3, step: 0.1 }), [0, 0.1, 0.2, 0.3]);
  assert.equal(scalePoints(undefined).length, 10);
  // Escala longa ou invertida vira campo numérico.
  assert.deepEqual(scalePoints({ min: 0, max: 100 }), []);
  assert.deepEqual(scalePoints({ min: 5, max: 1 }), []);
  assert.deepEqual(scalePoints({ min: 1, max: 3, step: 0 }), [1, 2, 3]);
});

test("o menu só oferece formulário a quem gere e acessa o prontuário", () => {
  const menu = read("./src/features/patients/components/patient-actions-menu.tsx");
  assert.match(menu, /canManage && canAccessRecords && \([\s\S]{0,200}onSendForm/);
  assert.match(menu, /canManage && can\(activeMembership, \"patients\.export\"\) && \([\s\S]{0,200}onExport/);
});

test("o arquivo exportado não leva o nome do paciente e o prontuário começa desmarcado", () => {
  const modal = read("./src/features/patients/components/export-data-modal.tsx");
  assert.match(modal, /link\.download = `paciente-\$\{patient\.id\}/);
  assert.match(modal, /useState<SectionId\[\]>\(\["profile", "agenda", "finances"\]\)/);
});

test("o progresso da clínica vem do backend, não do navegador", () => {
  const card = read("./src/features/dashboard/components/clinic-setup-card.tsx");
  const home = read("./src/features/dashboard/dashboard-home.tsx");
  assert.doesNotMatch(card + home, /localStorage/);
  assert.match(home, /organization\.manage_settings"\) && <ClinicSetupCard/);
});
