import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { roleCan } from "./src/features/organizations/capabilities.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r/g, "");
const backend = read("../backend/apps/organizations/permissions/capabilities.py");
const mirror = read("./src/features/organizations/capabilities.ts");
const names = (text) => [...text.matchAll(/"([a-z]+\.[a-z_]+)"/g)].map((match) => match[1]);

/** Permissões do cargo no backend, lidas da própria matriz. */
function backendRole(name) {
  const start = backend.indexOf(`OrganizationMembership.Role.${name.toUpperCase()}: frozenset(`);
  assert.ok(start > 0, name);
  return new Set(names(backend.slice(start, backend.indexOf("\n    ),", start))));
}

const known = [...new Set(names(mirror))];

test("a interface mostra o mesmo que o servidor permite", () => {
  assert.ok(known.length >= 12);
  for (const role of ["therapist", "receptionist", "finance", "viewer"]) {
    const allowed = backendRole(role);
    for (const capability of known) assert.equal(roleCan(role, capability), allowed.has(capability), `${role} ${capability}`);
  }
  const denied = backendRole("admin"); // o bloco do administrador lista o que ele não tem
  for (const capability of known) assert.equal(roleCan("admin", capability), !denied.has(capability), capability);
});

test("a Lia e a planilha de pacientes são de quem atende", () => {
  for (const role of ["owner", "admin", "therapist"]) assert.ok(roleCan(role, "assistant.use") && roleCan(role, "patients.export"));
  for (const role of ["receptionist", "finance", "viewer"]) assert.ok(!roleCan(role, "assistant.use") && !roleCan(role, "patients.export"));
});
