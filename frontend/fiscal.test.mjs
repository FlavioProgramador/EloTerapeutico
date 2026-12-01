import assert from "node:assert/strict";
import test from "node:test";

import {
  chargeState,
  checklistProgress,
  isSafeLink,
  monthTotals,
  sameClinicName,
  sortCharges,
} from "./src/features/settings/fiscal-rules.ts";

const charge = (id, extra = {}) => ({
  id,
  paid_on: "2026-11-10",
  amount: "0.10",
  refunded: false,
  document: null,
  ...extra,
});
const doc = (kind, outdated = false) => ({ kind, outdated, number: "1", link: "", has_file: false, amount: "0.10" });

test("checklist aponta o próximo passo que falta", () => {
  const steps = [
    { id: "document", done: true },
    { id: "city", done: false },
    { id: "enabled", done: false },
  ];
  assert.deepEqual(checklistProgress(steps), { done: 1, total: 3, next: "city" });
  assert.equal(checklistProgress(steps.map((step) => ({ ...step, done: true }))).next, undefined);
});

test("o que pede ação vem primeiro", () => {
  const rows = [
    charge(1, { document: doc("nfse") }),
    charge(2, { document: doc("receita_saude") }),
    charge(3, { paid_on: "2026-11-20" }),
    charge(4),
    charge(5, { document: doc("nfse"), refunded: true }),
    charge(6, { document: doc("receita_saude", true) }),
  ];
  assert.deepEqual(sortCharges(rows).map((row) => row.id), [5, 6, 4, 3, 1, 2]);
  assert.equal(chargeState(rows[4]), "attention");
});

test("totais em centavos e sem as estornadas", () => {
  const rows = [
    charge(1),
    charge(2, { amount: "0.20" }),
    charge(3, { document: doc("nfse", true), amount: "5.00" }),
    charge(4, { document: doc("nfse"), refunded: true, amount: "9.00" }),
    charge(5, { document: doc("receita_saude"), amount: "1.00" }),
  ];
  assert.deepEqual(monthTotals(rows), { pending: 0.3, invoice: 5, receipt: 1, attention: 2 });
});

test("só link https é aberto", () => {
  assert.equal(isSafeLink("https://nota.example.test/1"), true);
  for (const link of ["", "http://nota.example.test", "javascript:alert(1)", "data:text/html,x", "nota"]) {
    assert.equal(isSafeLink(link), false, link);
  }
});

test("nome da clínica confere sem maiúsculas e espaços, nunca vazio", () => {
  assert.equal(sameClinicName("  clínica   fictícia ", "Clínica Fictícia"), true);
  assert.equal(sameClinicName("Clínica", "Clínica Fictícia"), false);
  assert.equal(sameClinicName("", ""), false);
});
