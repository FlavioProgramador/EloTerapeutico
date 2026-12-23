import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  announcePlanRestriction,
  asPlanFeature,
  moduleForPath,
  onPlanRestriction,
  planRestrictionFrom,
  restrictionTitle,
  upgradePath,
} from "./src/features/billing/plan-access.ts";

const refusal = (code, details) => ({ error: { code, message: "O plano Essencial não inclui Financeiro.", details } });

test("reconhece a recusa por plano e o recurso que falta", () => {
  assert.deepEqual(planRestrictionFrom(403, refusal("PLAN_FEATURE_REQUIRED", { feature: "financial" })), {
    code: "PLAN_FEATURE_REQUIRED",
    message: "O plano Essencial não inclui Financeiro.",
    feature: "financial",
  });
  for (const code of ["PLAN_PATIENT_LIMIT_REACHED", "PLAN_STORAGE_LIMIT_REACHED", "CLINIC_SUBSCRIPTION_INACTIVE"]) {
    assert.equal(planRestrictionFrom(403, refusal(code, null))?.code, code);
  }
});

test("outros erros não viram convite para upgrade", () => {
  assert.equal(planRestrictionFrom(403, refusal("PERMISSION_DENIED", null)), null);
  assert.equal(planRestrictionFrom(400, refusal("PLAN_FEATURE_REQUIRED", null)), null);
  assert.equal(planRestrictionFrom(403, { detail: "Sem permissão" }), null);
  assert.equal(planRestrictionFrom(undefined, undefined), null);
});

test("o destino é sempre a tela de upgrade, só com recurso conhecido", () => {
  assert.equal(upgradePath("forms"), "/billing/upgrade?recurso=forms");
  assert.equal(upgradePath(null), "/billing/upgrade");
  assert.equal(asPlanFeature("toString"), null);
  assert.equal(asPlanFeature(["forms"]), null);
  assert.equal(restrictionTitle({ code: "PLAN_PATIENT_LIMIT_REACHED", feature: "patients" }), "Limite de pacientes atingido");
});

test("cada módulo vendido por plano tem o aviso de leitura", () => {
  assert.equal(moduleForPath("/dashboard/financeiro"), "financial");
  assert.equal(moduleForPath("/dashboard/records/12"), "clinical_records");
  assert.equal(moduleForPath("/dashboard/financeiro-antigo"), null);
  assert.equal(moduleForPath("/dashboard/patients"), null);
});

test("o cliente HTTP avisa a tela e o painel escuta", () => {
  globalThis.window = new EventTarget();
  const seen = [];
  const stop = onPlanRestriction((restriction) => seen.push(restriction.feature));
  const restriction = { code: "PLAN_FEATURE_REQUIRED", message: "", feature: "forms" };
  announcePlanRestriction(restriction);
  stop();
  announcePlanRestriction(restriction);
  delete globalThis.window;
  assert.deepEqual(seen, ["forms"]);

  assert.match(readFileSync("src/lib/api.ts", "utf8"), /announcePlanRestriction\(restriction\)/);
  const layout = readFileSync("src/app/dashboard/layout.tsx", "utf8");
  assert.match(layout, /<PlanRestrictionListener \/>/);
  assert.match(layout, /<PlanReadOnlyNotice \/>/);
});
