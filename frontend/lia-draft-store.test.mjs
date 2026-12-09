import test from "node:test";
import assert from "node:assert/strict";

import { liaDraftStore } from "./src/features/assistant/lia-draft-store.ts";

const memory = new Map();
globalThis.window = {
  sessionStorage: {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  },
};

const isTemplate = (value) => typeof value?.name === "string" && typeof value?.content === "string";

test("guarda o rascunho só na aba e devolve o mesmo texto", () => {
  const store = liaDraftStore("teste:modelo", isTemplate);
  store.save({ name: "Contrato fictício", content: "Texto {{paciente.nome}}" });

  const draft = store.parse(store.snapshot());

  assert.equal(draft.value.name, "Contrato fictício");
  assert.equal(typeof draft.savedAt, "number");
  store.clear();
  assert.equal(store.snapshot(), null);
  assert.equal(store.parse(store.snapshot()), null);
});

test("ignora conteúdo quebrado ou de outro formato", () => {
  const store = liaDraftStore("teste:modelo", isTemplate);

  assert.equal(store.parse("{não é json"), null);
  assert.equal(store.parse(JSON.stringify({ savedAt: 1, value: { name: 3 } })), null);
  assert.equal(store.parse(JSON.stringify({ value: { name: "x", content: "y" } })), null);
});

test("cada editor tem a sua chave: formulário e modelo não se misturam", () => {
  const forms = liaDraftStore("teste:formulario", isTemplate);
  const templates = liaDraftStore("teste:modelo", isTemplate);
  forms.save({ name: "Formulário", content: "" });

  assert.equal(templates.snapshot(), null);
  forms.clear();
});
