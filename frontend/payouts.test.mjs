import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { compareRules, defaultDueDate, formatPercent, parsePercent, ruleTarget, shiftMonth } from "./src/features/financeiro/payout-rules.ts";

const scope = (extra = {}) => ({ therapist: null, patient: null, insurance: null, service_type: null, ...extra });

test("a lista de regras segue a ordem em que elas valem", () => {
  const ordered = [
    scope({ patient: 1, therapist: 9 }),
    scope({ patient: 1 }),
    scope({ insurance: 1, therapist: 9 }),
    scope({ insurance: 1 }),
    scope({ service_type: 1, therapist: 9 }),
    scope({ service_type: 1 }),
    scope({ therapist: 9 }),
    scope(),
  ];
  assert.deepEqual([...ordered].reverse().sort(compareRules), ordered);
  assert.equal(ruleTarget(scope()), "default");
});

test("o mês vira o ano nos dois sentidos", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-03", -15), "2024-12");
});

test("o vencimento sugerido nunca fica no passado", () => {
  assert.equal(defaultDueDate("2026-12", "2026-12-31"), "2027-01-10");
  assert.equal(defaultDueDate("2026-10", "2026-11-30"), "2026-11-30");
});

test("percentual aceita vírgula e recusa o que não faz sentido", () => {
  assert.equal(parsePercent("33,5"), "33.50");
  assert.equal(parsePercent("0"), "0.00");
  assert.equal(parsePercent(" 100 % "), "100.00");
  for (const value of ["", "101", "-1", "1,234", "abc", "100,01"]) assert.equal(parsePercent(value), null, value);
  assert.equal(formatPercent("33.50"), "33,5%");
  assert.equal(parsePercent(formatPercent("12.25")), "12.25");
});

test("a tela diz que confirmar não paga ninguém", () => {
  const modal = readFileSync(new URL("./src/features/financeiro/components/payout-closing-modal.tsx", import.meta.url), "utf8");
  assert.match(modal, /O Elo não faz pagamentos/);
});
