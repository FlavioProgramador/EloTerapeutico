import test from "node:test";
import assert from "node:assert/strict";

import { initials, responseDetail, tabForCounter, whenLabel } from "./src/features/forms/responses-format.ts";

const now = new Date(2026, 11, 8, 15, 0);
const at = (day, hour = 9, minute = 12) => new Date(2026, 11, day, hour, minute).toISOString();

test("datas próximas viram hoje e ontem; as demais, dia/mês/ano", () => {
  assert.equal(whenLabel(at(8), now), "hoje, 09:12");
  assert.equal(whenLabel(at(7, 18, 40), now), "ontem, 18:40");
  assert.equal(whenLabel(at(5), now), "05/12/2026");
});

test("nova mostra quando respondeu e quando foi enviada", () => {
  const row = { sent_at: at(5), submitted_at: at(8), reviewed_at: null, reviewed_by: null, link_expires_at: null };
  assert.equal(responseDetail(row, "new", now), "Respondido hoje, 09:12 · enviado 05/12/2026");
});

test("revisada diz quem revisou", () => {
  const row = { sent_at: at(5), submitted_at: at(7), reviewed_at: at(8, 10, 0), reviewed_by: "Pessoa Fictícia", link_expires_at: null };
  assert.equal(responseDetail(row, "reviewed", now), "Respondido ontem, 09:12 · revisado por Pessoa Fictícia hoje, 10:00");
});

test("aguardando mostra até quando o link vale, ou que venceu", () => {
  const base = { sent_at: at(5), submitted_at: null, reviewed_at: null, reviewed_by: null };
  assert.equal(responseDetail({ ...base, link_expires_at: at(12) }, "waiting", now), "enviado 05/12/2026 · link vale até 12/12/2026");
  assert.equal(responseDetail({ ...base, link_expires_at: at(6) }, "waiting", now), "enviado 05/12/2026 · link vencido");
  assert.equal(responseDetail({ ...base, link_expires_at: null }, "waiting", now), "enviado 05/12/2026 · link vencido");
});

test("iniciais do avatar", () => {
  assert.equal(initials("Ana Fictícia"), "AF");
  assert.equal(initials("bruno"), "B");
  assert.equal(initials("Carla de Souza Modelo"), "CM");
  assert.equal(initials("   "), "?");
});

test("o contador de respondidos abre nas novas quando há novas", () => {
  assert.equal(tabForCounter("answered", 2), "new");
  assert.equal(tabForCounter("answered", 0), "reviewed");
  assert.equal(tabForCounter("answered", null), "reviewed");
  assert.equal(tabForCounter("waiting", 3), "waiting");
});
