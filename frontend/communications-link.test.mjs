import test from "node:test";
import assert from "node:assert/strict";

import { communicationsLink } from "./src/features/communications/communications-link.ts";

const link = (query) => communicationsLink(new URLSearchParams(query));

test("o atalho do endereço diz a aba, e cada atalho é diferente do anterior", () => {
  assert.equal(link("aba=automacoes").tab, "automations");
  assert.deepEqual(link("aba=historico&status=failed"), { id: "historico|failed", tab: "history", status: "failed" });
  assert.notEqual(link("aba=automacoes").id, link("aba=historico").id);
});

test("sem aba conhecida, nada muda na tela", () => {
  for (const query of ["", "aba=outra", "status=failed"]) assert.deepEqual(link(query), { id: "", tab: null, status: "" });
});
