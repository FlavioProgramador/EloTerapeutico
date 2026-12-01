import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { SETTINGS_SECTIONS, can, canManagePatient, canManageSection, canOpenRecord, isOwner, isOwnOnly } from "./src/features/organizations/capabilities.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r/g, "");
const names = (text) => new Set([...text.matchAll(/"([a-z]+\.[a-z_]+)"/g)].map((match) => match[1]));

test("a interface só pergunta por permissões que o servidor conhece", () => {
  const backend = read("../backend/apps/organizations/permissions/capabilities.py");
  const known = names(backend.slice(backend.indexOf("CAPABILITIES = {"), backend.indexOf("\n} |")));
  const source = read("./src/features/organizations/capabilities.ts");
  const asked = names(source.slice(source.indexOf("export type Capability"), source.indexOf("/** Enquanto")));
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
test("as seções de Configurações são as mesmas no servidor e na tela", () => {
  const source = read("../backend/apps/organizations/permissions/sections.py");
  const backend = [...source.matchAll(/^ {4}"([a-z_]+)": \(/gm)].map((match) => match[1]);
  assert.deepEqual([...SETTINGS_SECTIONS], backend);
  const page = read("./src/features/settings/settings-page.tsx");
  const used = [...page.matchAll(/needs: "settings\.([a-z_]+)_view"/g)].map((match) => match[1]);
  // Banco fica dentro de Clínica e o recebimento online, no Financeiro.
  assert.deepEqual(used.sort(), backend.filter((name) => !["bank", "online_payments"].includes(name)).sort());
});

test("alterar uma seção exige a permissão dela; carregando, não", () => {
  assert.equal(canManageSection({ capabilities: ["settings.rooms_manage"] }, "rooms"), true);
  assert.equal(canManageSection({ capabilities: ["settings.rooms_view"] }, "rooms"), false);
  assert.equal(canManageSection(null, "rooms"), false);
});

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

const ALL_PATIENTS = { capabilities: ["patients.update", "records.view"], scopes: { patients: "all", "patients.manage": "all", "patients.care": "all" } };
const OWN_PATIENTS = { capabilities: ["patients.update", "records.view"], scopes: { patients: "own", "patients.manage": "own", "patients.care": "own" } };
const FRONT_DESK = { capabilities: ["patients.update"], scopes: { patients: "all", "patients.manage": "none", "patients.care": "none" } };
const MINE = { therapist: 7 };
const COLLEAGUE = { therapist: 8 };

test("proprietário e administrador gerem o paciente de qualquer profissional", () => {
  for (const patient of [MINE, COLLEAGUE]) {
    assert.equal(canManagePatient(ALL_PATIENTS, patient, 7), true);
    assert.equal(canOpenRecord(ALL_PATIENTS, patient, 7), true);
  }
  assert.equal(isOwnOnly(ALL_PATIENTS, "patients"), false);
});

test("terapeuta gere só os próprios; recepção, nenhum", () => {
  assert.equal(canManagePatient(OWN_PATIENTS, MINE, 7), true);
  assert.equal(canManagePatient(OWN_PATIENTS, COLLEAGUE, 7), false);
  assert.equal(canOpenRecord(OWN_PATIENTS, COLLEAGUE, 7), false);
  assert.equal(canManagePatient(OWN_PATIENTS, {}, undefined), false);
  assert.equal(isOwnOnly(OWN_PATIENTS, "patients"), true);
  assert.equal(canManagePatient(FRONT_DESK, MINE, 7), false);
  assert.equal(canOpenRecord(FRONT_DESK, MINE, 7), false);
});

test("carregando, ninguém gere nem abre prontuário", () => {
  assert.equal(canManagePatient(null, MINE, 7), false);
  assert.equal(canOpenRecord(undefined, MINE, 7), false);
  assert.equal(canManagePatient({ capabilities: ["patients.update"] }, MINE, 7), false);
});
