import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { promptsFor, screenFor } from "./src/features/assistant/companion/screens.ts";

test("cada tela do painel vira uma chave conhecida, sem levar o endereço", () => {
  assert.equal(screenFor("/dashboard").key, "visao_geral");
  assert.equal(screenFor("/dashboard", "reports").key, "relatorios");
  assert.equal(screenFor("/dashboard/agenda").key, "agenda");
  assert.equal(screenFor("/dashboard/patients/42").key, "pacientes");
  assert.equal(screenFor("/dashboard/records/42").key, "prontuario");
  assert.equal(screenFor("/dashboard/desconhecida").key, "visao_geral");
});

test("as chaves da tela são as mesmas do servidor", async () => {
  const server = await readFile("../backend/apps/assistant/services/assistant.py", "utf8");
  const block = server.slice(server.indexOf("SCREENS: dict"), server.indexOf("def screen_note"));
  for (const path of ["agenda", "patients", "records", "documentos", "formularios", "financeiro", "comunicacoes", "notificacoes", "assinatura", "configuracoes"]) {
    assert.ok(block.includes(`"${screenFor(`/dashboard/${path}`).key}":`), path);
  }
});

test("pergunta que depende de um dado só aparece para quem pode consultá-lo", () => {
  const finance = screenFor("/dashboard/financeiro");
  assert.equal(promptsFor(finance, []).length, 0);
  assert.equal(promptsFor(finance, ["financeiro"]).length, 3);
});

test("no prontuário a Lia avisa que não lê o conteúdo", () => {
  assert.match(screenFor("/dashboard/records/1").hello, /não leio o prontuário/);
});

test("o mini chat usa o controlador da tela da Lia e repete as garantias", async () => {
  const chat = await readFile("./src/features/assistant/companion/mini-chat.tsx", "utf8");
  assert.match(chat, /Nada é feito sem a sua confirmação/);
  assert.match(chat, /não vão para o serviço de IA/);
  assert.doesNotMatch(chat, /fetch\(|api\.post/);
});
