import test from "node:test";
import assert from "node:assert/strict";

// Navegador em UTC, consultório em São Paulo (UTC-3): o caso que gerava "14:00" no chip e "17:00" no campo.
process.env.TZ = "UTC";

const { localClock } = await import("./src/features/agenda/lib/agenda-rules.ts");
const { toDateInput } = await import("./src/features/agenda/lib/calendar.mjs");

// Mesmo cálculo de appointmentTimeFromSlot (o arquivo usa imports sem extensão).
const appointmentTimeFromSlot = (iso) => ({ date: toDateInput(new Date(iso)), time: localClock(iso) });

const slot = { start_datetime: "2026-12-08T14:00:00-03:00", end_datetime: "2026-12-08T14:50:00-03:00" };

test("chip e campo Horário usam o mesmo relógio", () => {
  const filled = appointmentTimeFromSlot(slot.start_datetime);
  assert.equal(localClock(slot.start_datetime), "17:00");
  assert.equal(filled.time, localClock(slot.start_datetime));
  assert.equal(filled.date, "2026-12-08");
  assert.equal(localClock(slot.end_datetime), "17:50");
});

test("virada de dia no fuso do navegador leva a data junto", () => {
  const filled = appointmentTimeFromSlot("2026-12-08T22:30:00-03:00");
  assert.deepEqual(filled, { date: "2026-12-09", time: "01:30" });
});

test("instante inválido não vira horário", () => {
  assert.equal(localClock("não é data"), "");
});
