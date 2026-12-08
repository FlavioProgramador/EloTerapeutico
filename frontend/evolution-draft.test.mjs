import test from "node:test";
import assert from "node:assert/strict";

import { draftToMarkdown, mergeDraft, notesProblem } from "./src/features/assistant/evolution-draft-rules.ts";

const draft = "Relato e temas trazidos:\no paciente relatou ansiedade.\n\nIntervenções e manejo:\nNão registrado nas anotações.";

test("títulos de seção viram negrito, o resto fica igual", () => {
  assert.equal(
    draftToMarkdown(draft),
    "**Relato e temas trazidos**\no paciente relatou ansiedade.\n\n**Intervenções e manejo**\nNão registrado nas anotações.",
  );
  assert.equal(draftToMarkdown("Plano: algo"), "Plano: algo");
});

test("substituir troca o texto; anexar mantém as anotações em cima", () => {
  assert.equal(mergeDraft("anotações", draft, "replace").startsWith("**Relato"), true);
  assert.equal(mergeDraft("anotações", draft, "append").startsWith("anotações\n\n**Relato"), true);
  assert.equal(mergeDraft("  ", draft, "append").startsWith("**Relato"), true);
});

test("anotações curtas ou longas demais não saem", () => {
  assert.match(notesProblem("ok"), /Escreva algumas anotações/);
  assert.match(notesProblem("x".repeat(6001)), /6000/);
  assert.equal(notesProblem("Paciente relatou semana difícil no trabalho."), null);
});
