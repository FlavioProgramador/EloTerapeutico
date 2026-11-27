import test from "node:test";
import assert from "node:assert/strict";
import {
  characterReport,
  filterTemplates,
  insertVariable,
  renderTemplatePreview,
  splitTemplate,
  unknownVariables,
} from "./src/features/communications/template-variables.ts";

test("prévia troca variáveis por exemplos fictícios", () => {
  assert.equal(renderTemplatePreview("Olá, {{ patient_name }}."), "Olá, Ana Exemplo.");
  assert.equal(renderTemplatePreview("{{desconhecida}}"), "{{desconhecida}}");
});

test("destaca variáveis conhecidas e desconhecidas", () => {
  const parts = splitTemplate("Oi {{patient_name}} {{x_y}}");
  assert.deepEqual(parts.filter((p) => p.kind === "variable").map((p) => p.known), [true, false]);
  assert.deepEqual(unknownVariables("{{patient_name}} {{diagnostico}}"), ["diagnostico"]);
});

test("insere variável na posição do cursor", () => {
  assert.deepEqual(insertVariable("Olá, .", "patient_name", 5), { text: "Olá, {{patient_name}}.", cursor: 21 });
});

test("contagem inclui rodapé e segmentos de SMS", () => {
  const sms = characterReport("Oi", "sms");
  assert.ok(sms.length > 100);
  assert.ok((sms.segments ?? 0) >= 2);
  assert.equal(characterReport("Oi", "in_app").length, 2);
});

test("filtro ignora acentos e respeita canal e situação", () => {
  const items = [
    { name: "Lembrete de sessão", body_template: "", channel: "email", category: "appointment_reminder", is_active: true },
    { name: "Cobrança", body_template: "", channel: "sms", category: "payment_due", is_active: false },
  ];
  assert.equal(filterTemplates(items, { search: "sessao", channel: "", category: "", status: "" }).length, 1);
  assert.equal(filterTemplates(items, { search: "", channel: "sms", category: "", status: "active" }).length, 0);
});
