import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(path, "utf8");
}

test("configurações usam services e BFF sem Web Storage", async () => {
  const sectionFiles = [
    "profile-section.tsx",
    "agenda-section.tsx",
    "clinic-section.tsx",
    "holidays-section.tsx",
    "attendance-section.tsx",
    "team-section.tsx",
    "security-section.tsx",
    "other-sections.tsx",
  ];
  const page = await source("./src/features/settings/settings-page.tsx");
  const sections = (
    await Promise.all(sectionFiles.map((file) => source(`./src/features/settings/sections/${file}`)))
  ).join("\n");
  const service = await (await Promise.all(["settings.service.ts", "clinic.ts"].map((file) => source(`./src/features/settings/${file}`)))).join(" ");
  assert.match(sections, /usePracticeSettings/);
  assert.match(sections, /useClinicBank/);
  assert.doesNotMatch(page + sections, /\bapi\.|axios|\bfetch\(/);
  assert.doesNotMatch(page + sections + service, /localStorage|sessionStorage/);
  assert.match(service, /auth\/settings\//);
  assert.match(service, /clinic\/bank\//);
  assert.match(service, /auth\/working-hours\//);
  assert.match(service, /auth\/sessions\//);
  // Preferências de notificação ficam na tela de Notificações; aqui só o atalho.
  assert.match(sections, /\/dashboard\/notificacoes/);
  // Links antigos (?tab=security etc.) continuam abrindo a seção certa.
  assert.match(page, /security: "seguranca"/);
});

test("configurações protegem dados financeiros e confirmam ações destrutivas", async () => {
  const clinic = await source("./src/features/settings/sections/clinic-section.tsx");
  const team = await source("./src/features/settings/sections/team-section.tsx");
  const usage = await source("./src/features/settings/clinic.ts");

  assert.match(clinic, /if \(data\.can_manage_bank\) \{\s+blocks\.push\(\{\s+id: "banco"/);
  assert.match(usage, /gcTime: 0/);
  assert.match(team, /useConfirm/);
  assert.match(team, /tone: "danger"/);
});

test("central de notificações mantém ações e filtros no service", async () => {
  const page = await source("./src/features/communications/notifications-page.tsx");
  const service = await source("./src/features/communications/communications.service.ts");
  const bell = await source("./src/features/communications/notification-bell.tsx");

  assert.match(page, /Não lidas/);
  assert.match(page, /Arquivadas/);
  assert.match(page, /useArchiveNotification/);
  assert.match(service, /unread-count/);
  assert.match(service, /archive-read/);
  assert.match(service, /notifications\/preferences/);
  assert.match(bell, /99\+/);
  assert.doesNotMatch(page + bell, /dangerouslySetInnerHTML/);
});
