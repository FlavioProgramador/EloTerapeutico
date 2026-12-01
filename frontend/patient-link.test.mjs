import assert from "node:assert/strict";
import test from "node:test";

import { parsePatientLink } from "./src/features/landing/patient-link.ts";

const ORIGIN = "https://app.elo.test";

test("abre links de paciente do próprio site, preservando o token", () => {
  assert.deepEqual(parsePatientLink("https://app.elo.test/cadastro-paciente#token=abc", ORIGIN), {
    ok: true,
    kind: "cadastro",
    href: "/cadastro-paciente#token=abc",
  });
  assert.equal(parsePatientLink("/comunicacoes/acao/xyz", ORIGIN).ok, true);
  assert.equal(parsePatientLink("app.elo.test/consulta-online/paciente?t=1", ORIGIN).ok, true);
});

test("recusa link de outro site, vazio ou que não é de paciente", () => {
  assert.deepEqual(parsePatientLink("https://golpe.example/cadastro-paciente#token=abc", ORIGIN), {
    ok: false,
    reason: "foreign",
  });
  assert.deepEqual(parsePatientLink("   ", ORIGIN), { ok: false, reason: "empty" });
  assert.deepEqual(parsePatientLink("https://app.elo.test/dashboard", ORIGIN), { ok: false, reason: "unknown" });
  assert.equal(parsePatientLink("javascript:alert(1)", ORIGIN).ok, false);
  assert.equal(parsePatientLink("//golpe.example/cadastro-paciente", ORIGIN).ok, false);
});
