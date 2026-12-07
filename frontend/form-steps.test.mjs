import assert from "node:assert/strict";
import test from "node:test";

import {
  answerLabel,
  answerProblem,
  answeredCount,
  buildSteps,
  draftKey,
  estimateMinutes,
  firstProblem,
  packDraft,
  payloadOf,
  resumeIndex,
  unpackDraft,
} from "./src/features/communications/public/form-steps.ts";

const field = (id, type, extra = {}) => ({ id, type, label: `P${id}`, required: false, ...extra });
const FIELDS = [
  field(1, "heading", { label: "Parte A", help_text: "Sem pressa" }),
  field(2, "radio", { required: true, config: { options: ["Sim", "Não"] } }),
  field(3, "long_text"),
  field(4, "heading", { label: "Parte B" }),
  field(5, "scale", { config: { min: 0, max: 10 } }),
];
const STEPS = buildSteps(FIELDS);

test("título não vira tela: rotula as perguntas seguintes", () => {
  assert.deepEqual(STEPS.map(({ field: { id }, section, opensSection }) => [id, section, opensSection]), [
    [2, "Parte A", true],
    [3, "Parte A", false],
    [5, "Parte B", true],
  ]);
  assert.equal(STEPS[0].sectionHelp, "Sem pressa");
  assert.deepEqual(buildSteps([field(1, "heading")]), []);
});

test("a estimativa nunca é zero e cresce com o texto", () => {
  assert.equal(estimateMinutes([]), 1);
  assert.ok(estimateMinutes(buildSteps(Array.from({ length: 9 }, (_, i) => field(i, "long_text")))) > estimateMinutes(buildSteps(Array.from({ length: 9 }, (_, i) => field(i, "radio")))));
});

test("obrigatória vazia e número fora da faixa avisam na hora", () => {
  assert.match(answerProblem(FIELDS[1], undefined), /precisa de resposta/);
  assert.match(answerProblem(field(9, "short_text", { required: true }), "   "), /precisa de resposta/);
  assert.equal(answerProblem(FIELDS[2], ""), null);
  const number = field(9, "number", { config: { min: 0, max: 10 } });
  assert.equal(answerProblem(number, "7,5"), null);
  assert.equal(answerProblem(number, 0), null);
  assert.match(answerProblem(number, "abc"), /número/);
  assert.match(answerProblem(number, "11"), /maior valor é 10/);
  assert.match(answerProblem(number, "-1"), /menor valor é 0/);
});

test("o envio para na primeira pergunta com problema", () => {
  assert.deepEqual(firstProblem(STEPS, {}), { index: 0, message: "Esta pergunta precisa de resposta." });
  assert.equal(firstProblem(STEPS, { 2: "Sim" }), null);
});

test("retoma depois da última respondida, e zero conta como resposta", () => {
  assert.equal(resumeIndex(STEPS, {}), 0);
  assert.equal(resumeIndex(STEPS, { 2: "Sim" }), 1);
  assert.equal(resumeIndex(STEPS, { 5: 0 }), 3);
  assert.equal(answeredCount(STEPS, { 2: "Sim", 5: 0, 3: "" }), 2);
});

test("só vai o que é deste formulário e tem conteúdo", () => {
  assert.deepEqual(payloadOf(STEPS, { 2: "Sim", 3: "  ", 5: 0, 99: "de outro" }), { 2: "Sim", 5: 0 });
});

test("a revisão mostra a resposta como foi dada", () => {
  assert.equal(answerLabel(field(1, "date"), "2026-12-01"), "01/12/2026");
  assert.equal(answerLabel(field(1, "checkbox"), ["A", "B"]), "A, B");
  assert.equal(answerLabel(field(1, "scale"), 0), "0");
  assert.equal(answerLabel(field(1, "short_text"), ""), "Sem resposta");
});

test("o rascunho volta igual, e vence com o link ou em 7 dias", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const answers = { 2: "Sim", 5: 0 };
  const day = 24 * 3600 * 1000;
  const long = packDraft(answers, undefined, now);
  assert.deepEqual(unpackDraft(long, STEPS, now + 6 * day), answers);
  assert.equal(unpackDraft(long, STEPS, now + 8 * day), null);
  const short = packDraft(answers, "2026-12-01T13:00:00Z", now);
  assert.deepEqual(unpackDraft(short, STEPS, now + 1000), answers);
  assert.equal(unpackDraft(short, STEPS, now + 2 * 3600 * 1000), null);
});

test("rascunho estranho é ignorado, e pergunta que saiu some dele", () => {
  for (const raw of [null, "", "{", "[]", "{}", JSON.stringify({ until: "x", answers: {} }), JSON.stringify({ until: 9e15, answers: null })]) {
    assert.equal(unpackDraft(raw, STEPS, 0), null);
  }
  assert.deepEqual(unpackDraft(packDraft({ 2: "Sim", 77: "x" }, undefined, 0), STEPS, 1), { 2: "Sim" });
  assert.equal(unpackDraft(packDraft({ 77: "x" }, undefined, 0), STEPS, 1), null);
});

test("a chave guardada no aparelho não contém o link", async () => {
  const key = await draftKey("segredo-do-link");
  assert.match(key, /^elo:formulario:[0-9a-f]{24}$/);
  assert.ok(!key.includes("segredo"));
  assert.notEqual(key, await draftKey("outro-link"));
  assert.equal(key, await draftKey("segredo-do-link"));
});
