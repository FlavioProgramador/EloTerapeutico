import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  NOTIFICATION_CATEGORIES,
  buildPreferenceMatrix,
  channelEnabled,
  dayGroupLabel,
  notificationSummary,
  relativeTime,
  safeInternalHref,
} from "./src/features/communications/notification-meta.ts";

const source = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("links das notificações só aceitam rotas internas", () => {
  assert.equal(safeInternalHref("/dashboard/agenda?date=2026-11-26&view=day"), "/dashboard/agenda?date=2026-11-26&view=day");
  assert.equal(safeInternalHref("javascript:alert(1)"), null);
  assert.equal(safeInternalHref("https://exemplo.test"), null);
  assert.equal(safeInternalHref("//exemplo.test/x"), null);
  assert.equal(safeInternalHref("/\\exemplo.test"), null);
  assert.equal(safeInternalHref(""), null);
});

test("o sino usa resumo fixo por tipo, nunca o texto gravado", () => {
  assert.equal(
    notificationSummary("appointment.cancelled_by_team", "agenda"),
    "A equipe cancelou uma sessão sua",
  );
  assert.equal(notificationSummary("tipo.desconhecido", "financial"), "Nova atualização em Financeiro");
  assert.equal(notificationSummary("tipo.desconhecido", "inexistente"), "Nova atualização em Sistema");
});

test("datas relativas em português", () => {
  const now = new Date(2026, 10, 26, 15, 0);
  assert.equal(relativeTime(new Date(2026, 10, 26, 14, 59, 40).toISOString(), now), "agora");
  assert.equal(relativeTime(new Date(2026, 10, 26, 14, 40).toISOString(), now), "há 20 min");
  assert.equal(relativeTime(new Date(2026, 10, 26, 9, 0).toISOString(), now), "há 6 h");
  assert.equal(relativeTime(new Date(2026, 10, 25, 14, 30).toISOString(), now), "ontem às 14:30");
  assert.equal(relativeTime(new Date(2026, 10, 20, 9, 5).toISOString(), now), "20/11 às 09:05");
  assert.equal(dayGroupLabel(new Date(2026, 10, 26, 8).toISOString(), now), "Hoje");
  assert.equal(dayGroupLabel(new Date(2026, 10, 25, 8).toISOString(), now), "Ontem");
  assert.match(dayGroupLabel(new Date(2026, 10, 20, 8).toISOString(), now), /^Sexta-feira, 20 de novembro$/);
});

test("preferências seguem a mesma regra do backend", () => {
  const prefs = {
    in_app_enabled: true,
    email_enabled: false,
    category_preferences: { agenda: { in_app: false, email: true }, security: { in_app: false } },
    locked_channels: { security: ["in_app"] },
  };
  assert.equal(channelEnabled(prefs, "agenda", "in_app"), false);
  assert.equal(channelEnabled(prefs, "agenda", "email"), true);
  assert.equal(channelEnabled(prefs, "financial", "in_app"), true);
  assert.equal(channelEnabled(prefs, "financial", "email"), false);
  assert.equal(channelEnabled(prefs, "security", "in_app"), true);
  const matrix = buildPreferenceMatrix(prefs);
  assert.deepEqual(Object.keys(matrix).sort(), NOTIFICATION_CATEGORIES.map((c) => c.value).sort());
});

test("sino e central não mostram dados internos fora do lugar", async () => {
  const bell = await source("./src/features/communications/notification-bell.tsx");
  const item = await source("./src/features/communications/notification-list-item.tsx");
  assert.doesNotMatch(bell, /notification\.(message|title)/);
  assert.match(bell, /safeInternalHref/);
  assert.match(item, /safeInternalHref/);
  assert.doesNotMatch(item, /metadata/);
});

test("preferências usam o toast do app (sonner), que tem provider no dashboard", async () => {
  const panel = await source("./src/features/communications/notification-preferences-panel.tsx");
  assert.match(panel, /from "sonner"/);
  assert.doesNotMatch(panel, /useToast/);
});
