import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { changeType, copyOf, findProblem, isSaved, move, newField, previewFields, toEditor, toPayload } from "./src/features/forms/form-model.ts";

const radio = (extra = {}) => ({ ...newField("radio"), label: "Dorme bem?", config: { options: ["Sim", "Não"] }, ...extra });

test("só pergunta salva leva id: é ele que preserva as respostas", () => {
  const { fields } = toPayload(" Nome ", "", "outro", [radio({ id: 7 }), radio()]);
  assert.equal(fields[0].id, 7);
  assert.ok(!("id" in fields[1]));
  assert.deepEqual(fields.map((field) => field.order), [1, 2]);
  assert.ok(isSaved(7) && isSaved("7") && !isSaved("tmp-7") && !isSaved(undefined));
});

test("modelo do sistema vira pergunta nova, sem id", () => {
  const { fields } = toPayload("A", "", "outro", toEditor([{ type: "radio", label: "P", order: 1, config: { options: ["A", "B"] } }]));
  assert.ok(!("id" in fields[0]));
});

test("opções vazias não vão, e repetidas são avisadas", () => {
  assert.deepEqual(toPayload("A", "", "outro", [radio({ config: { options: [" Sim ", "", "Não"] } })]).fields[0].config.options, ["Sim", "Não"]);
  assert.match(findProblem("A", [radio({ config: { options: ["Sim", "sim "] } })]).message, /repetidas/);
  assert.match(findProblem("A", [radio({ config: { options: ["Sim", " "] } })]).message, /duas opções/);
});

test("o problema diz qual pergunta corrigir", () => {
  assert.match(findProblem(" ", [radio()]).message, /nome/);
  assert.match(findProblem("A", [newField("heading")]).message, /pelo menos uma pergunta/);
  const blank = radio({ id: 9, label: " " });
  assert.deepEqual(findProblem("A", [radio(), blank]), { id: 9, message: "Escreva a pergunta." });
  for (const config of [{ min: 5, max: 5 }, { min: NaN, max: 3 }, { min: 0, max: 1.5 }]) {
    assert.match(findProblem("A", [{ ...newField("scale"), label: "E", config }]).message, /escala/);
  }
  assert.equal(findProblem("A", [radio(), { ...newField("scale"), label: "E" }]), null);
});

test("trocar o tipo guarda o texto, e entre escolhas guarda as opções", () => {
  const many = changeType(radio({ id: 3, required: true }), "checkbox");
  assert.deepEqual([many.id, many.type, many.config.options, many.required], [3, "checkbox", ["Sim", "Não"], true]);
  const text = changeType(radio({ id: 3 }), "long_text");
  assert.deepEqual([text.id, text.label, text.config.options], [3, "Dorme bem?", undefined]);
  assert.equal(changeType(radio({ required: true }), "heading").required, false);
});

test("a cópia é outra pergunta e não mexe na original", () => {
  const original = radio({ id: 3, internal_id: "phq9_1" });
  const copy = copyOf(original);
  copy.config.options[0] = "Mudou";
  assert.ok(!isSaved(copy.id) && copy.internal_id === "");
  assert.equal(original.config.options[0], "Sim");
});

test("mover respeita os limites", () => {
  assert.deepEqual(move(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(move(["a", "b"], 0, 5), ["a", "b"]);
  assert.deepEqual(move(["a", "b"], -1, 0), ["a", "b"]);
});

test("a prévia tem ids únicos e esconde as ocultas", () => {
  const fields = previewFields([radio({ id: 4 }), radio(), radio({ is_visible: false }), newField("heading")]);
  assert.equal(fields.length, 3);
  assert.equal(new Set(fields.map((field) => field.id)).size, 3);
});

test("excluir pede confirmação e editar busca a versão do servidor", () => {
  const page = readFileSync(new URL("./src/features/forms/forms-page.tsx", import.meta.url), "utf8");
  assert.match(page, /action === "remove"\)[\s\S]{0,500}await confirm\(/);
  assert.match(page, /await formsService\.get\(form\.id\)/);
});
