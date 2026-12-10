import test from "node:test";
import assert from "node:assert/strict";

import { sessionDocumentUrl, sessionLabel, usesSession } from "./src/features/documents/session-document.ts";

test("modelo com marcador da sessão exige a sessão", () => {
  assert.equal(usesSession({ content: "Compareceu em {{sessao.data}}." }), true);
  assert.equal(usesSession({ content: "Em {{ sessao.horario }}" }), true);
  assert.equal(usesSession({ content: "Corpo", footer_content: "{{sessao.modalidade}}" }), true);
  assert.equal(usesSession({ content: "Emitido em {{documento.data_emissao}}." }), false);
  assert.equal(usesSession({}), false);
  // A lista de modelos não traz o conteúdo: vale o que o backend calculou.
  assert.equal(usesSession({ uses_session: true }), true);
  assert.equal(usesSession({ uses_session: false, content: "{{sessao.data}}" }), false);
});

test("rótulo da sessão com horário cheio e com minutos", () => {
  const start = new Date(2026, 2, 3, 14, 0).toISOString();
  const end = new Date(2026, 2, 3, 14, 50).toISOString();
  assert.equal(sessionLabel(start, end, "Online"), "03/03/2026, 14h às 14h50 · Online");
  const early = new Date(2026, 2, 3, 9, 30).toISOString();
  const earlyEnd = new Date(2026, 2, 3, 10, 0).toISOString();
  assert.equal(sessionLabel(early, earlyEnd), "03/03/2026, 9h30 às 10h");
});

test("link da agenda leva paciente e sessão", () => {
  assert.equal(sessionDocumentUrl(7, 42), "/dashboard/documentos?tab=generated&patient=7&sessao=42");
});
