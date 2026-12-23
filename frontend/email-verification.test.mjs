import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { getPublicErrorMessage } from "./src/lib/errors/public-error.ts";

const source = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("a recusa por e-mail não confirmado chega à pessoa com o motivo", async () => {
  const text = await source("../backend/apps/users/services/email_verification.py");
  const block = text.match(/MESSAGE = \(\s*((?:"[^"]*"\s*)+)\)/)[1];
  const message = [...block.matchAll(/"([^"]*)"/g)].map((part) => part[1]).join("");
  assert.match(message, /Confirme seu e-mail/);
  // Convites e comunicações usam o envelope; documentos e formulários, só "detail".
  const envelope = { error: { code: "EMAIL_NOT_VERIFIED", message, details: { detail: message } } };
  for (const [status, data] of [[403, envelope], [409, { detail: message }]]) {
    assert.equal(getPublicErrorMessage({ response: { status, data } }, "genérico"), message);
  }
});

test("quem não confirmou o e-mail vê o motivo e o atalho junto do convite", async () => {
  const banner = await source("./src/features/auth/components/email-verification-banner.tsx");
  assert.match(banner, /Reenviar link/);
  assert.match(banner, /convites e\s+mensagens a pacientes ficam bloqueados/);
  const team = await source("./src/features/settings/sections/team-section.tsx");
  assert.match(team, /<EmailVerificationNotice>/);
});
