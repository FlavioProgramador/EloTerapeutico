import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  announceMfaSetupRequired,
  isMfaSetupRequired,
  needsMfaSetup,
  onMfaSetupRequired,
} from "./src/features/organizations/mfa-policy.ts";
import { getPublicErrorMessage } from "./src/lib/errors/public-error.ts";

const source = (path) => readFile(new URL(path, import.meta.url), "utf8");
const envelope = (code, message = "") => ({ error: { code, message, details: null } });

test("só a recusa por falta do TOTP leva à configuração", () => {
  assert.equal(isMfaSetupRequired(403, envelope("MFA_SETUP_REQUIRED")), true);
  assert.equal(isMfaSetupRequired(403, envelope("PERMISSION_DENIED")), false);
  assert.equal(isMfaSetupRequired(409, envelope("OWN_MFA_REQUIRED")), false);
  assert.equal(isMfaSetupRequired(401, envelope("MFA_SETUP_REQUIRED")), false);
  for (const payload of [null, undefined, "texto", {}, { error: null }]) {
    assert.equal(isMfaSetupRequired(403, payload), false);
  }
});

test("a tela de configuração segue o que o servidor diz da clínica ativa", () => {
  assert.equal(needsMfaSetup({ mfa_setup_required: true }), true);
  assert.equal(needsMfaSetup({ mfa_setup_required: false }), false);
  assert.equal(needsMfaSetup({}), false);
  assert.equal(needsMfaSetup(null), false); // carregando
});

test("sessão aberta relê o contexto quando a clínica passa a exigir", () => {
  const target = new EventTarget();
  let calls = 0;
  const stop = onMfaSetupRequired(() => (calls += 1), target);
  announceMfaSetupRequired(target);
  assert.equal(calls, 1);
  stop();
  announceMfaSetupRequired(target);
  assert.equal(calls, 1);
  assert.doesNotThrow(() => announceMfaSetupRequired(undefined)); // no servidor não há janela
});

test("o painel dá lugar à configuração, sempre com saída", async () => {
  const layout = await source("./src/app/dashboard/layout.tsx");
  assert.ok(layout.indexOf("return <MfaSetupGate />") < layout.indexOf("<Sidebar"));
  const gate = await source("./src/features/organizations/components/mfa-setup-gate.tsx");
  assert.match(gate, /TwoFactorPanel onActivated/);
  assert.match(gate, /logout\(\)/);
  assert.match(gate, /switchOrganization/);
  const context = await source("./src/contexts/organization.tsx");
  assert.match(context, /onMfaSetupRequired\(\(\) => void refetch\(\{ cancelRefetch: false \}\)\)/);
});

test("quem liga sem ter TOTP lê o motivo, não um erro genérico", async () => {
  const text = await source("../backend/apps/organizations/exceptions/__init__.py");
  const block = text.match(/class OwnMFARequiredError[\s\S]*?default_detail = \(\s*((?:"[^"]*"\s*)+)\)/)[1];
  const message = [...block.matchAll(/"([^"]*)"/g)].map((part) => part[1]).join("");
  assert.match(message, /Ative primeiro/);
  const error = { response: { status: 409, data: envelope("OWN_MFA_REQUIRED", message) } };
  assert.equal(getPublicErrorMessage(error, "genérico"), message);
});
