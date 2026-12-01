import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { can, isOwner } from "./src/features/organizations/capabilities.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r/g, "");
const names = (text) => new Set([...text.matchAll(/"([a-z]+\.[a-z_]+)"/g)].map((match) => match[1]));

test("a interface só pergunta por permissões que o servidor conhece", () => {
  const backend = read("../backend/apps/organizations/permissions/capabilities.py");
  const known = names(backend.slice(backend.indexOf("CAPABILITIES = {"), backend.indexOf("\n}\n")));
  const asked = names(read("./src/features/organizations/capabilities.ts"));
  assert.ok(asked.size >= 14);
  for (const capability of asked) assert.ok(known.has(capability), capability);
});

test("vale a lista do servidor, seja qual for o cargo", () => {
  assert.equal(can({ role: "viewer", capabilities: ["records.view"] }, "records.view"), true);
  assert.equal(can({ role: "owner", capabilities: [] }, "records.view"), false);
  assert.equal(can(null, "records.view"), true); // carregando
  assert.equal(isOwner({ role: "owner" }), true);
  assert.equal(isOwner(null), false);
});

// Aqui o cargo é só texto, gestão da equipe ou escolha da tela inicial.
const ALLOWED = [
  "components/navigation/sidebar.tsx",
  "features/dashboard/dashboard-home.tsx",
  "features/organizations/capabilities.ts",
  "features/settings/sections/team-section.tsx",
];

test("nenhuma outra tela decide acesso pelo cargo na clínica", () => {
  const found = readdirSync(new URL("./src/", import.meta.url), { recursive: true })
    .map((path) => String(path).replaceAll("\\", "/"))
    .filter((path) => /\.tsx?$/.test(path))
    .filter((path) => /\b(activeMembership|membership|member)\??\.role\b/.test(read(`./src/${path}`)))
    .filter((path) => !ALLOWED.includes(path));
  assert.deepEqual(found, []);
});
