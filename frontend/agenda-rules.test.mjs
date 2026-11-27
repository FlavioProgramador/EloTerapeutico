import test from "node:test";
import assert from "node:assert/strict";

import {
  backendWeekday,
  leadTimeLabel,
  orderedWeekdayLabels,
  recurrencePreview,
  visibleAppointments,
  visibleHours,
} from "./src/features/agenda/lib/agenda-rules.ts";
import { buildMonthDays, periodBounds, startOfWeek } from "./src/features/agenda/lib/calendar.mjs";

const iso = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

test("backend weekday uses Monday = 0", () => {
  assert.equal(backendWeekday(new Date(2026, 10, 30)), 0); // segunda
  assert.equal(backendWeekday(new Date(2026, 10, 29)), 6); // domingo
});

test("weekly preview respects count and interval", () => {
  const dates = recurrencePreview({ start: new Date(2026, 10, 30, 10), frequency: "weekly", interval: 2, count: 3 });
  assert.deepEqual(dates.map(iso), ["2026-11-30", "2026-12-14", "2026-12-28"]);
});

test("custom weekdays every two weeks mirrors the backend rule", () => {
  const dates = recurrencePreview({
    start: new Date(2026, 10, 30, 10),
    frequency: "custom",
    weekdays: [0, 3],
    interval: 2,
    count: 4,
  });
  assert.deepEqual(dates.map(iso), ["2026-11-30", "2026-12-03", "2026-12-14", "2026-12-17"]);
});

test("preview stops at the end date", () => {
  const dates = recurrencePreview({
    start: new Date(2026, 10, 30, 10),
    frequency: "weekly",
    endsOn: "2026-12-21",
  });
  assert.equal(dates.length, 4);
});

test("monthly preview clamps to the last day of the month", () => {
  const dates = recurrencePreview({ start: new Date(2027, 0, 31, 9), frequency: "monthly", count: 3 });
  assert.deepEqual(dates.map(iso), ["2027-01-31", "2027-02-28", "2027-03-28"]);
});

test("hide past and cancelled sessions", () => {
  const now = new Date("2026-11-26T12:00:00Z");
  const items = [
    { id: 1, status: "completed", end_time: "2026-11-25T10:00:00Z" },
    { id: 2, status: "scheduled", end_time: "2026-11-27T10:00:00Z" },
    { id: 3, status: "cancelled", end_time: "2026-11-28T10:00:00Z" },
  ];
  assert.deepEqual(
    visibleAppointments(items, { hidePast: true, showCancelled: true, now }).map((item) => item.id),
    [2, 3],
  );
  assert.deepEqual(
    visibleAppointments(items, { hidePast: false, showCancelled: false, now }).map((item) => item.id),
    [1, 2],
  );
  // Filtro explícito por "Cancelada" sempre mostra as canceladas.
  assert.deepEqual(
    visibleAppointments(items, { hidePast: false, showCancelled: false, statusFilter: "cancelled", now }).map(
      (item) => item.id,
    ),
    [1, 2, 3],
  );
});

test("visible hours and week start helpers", () => {
  assert.deepEqual(visibleHours(8, 12), [8, 9, 10, 11]);
  assert.deepEqual(visibleHours(20, 8), [20]);
  assert.deepEqual(orderedWeekdayLabels(1).slice(0, 2), ["Seg", "Ter"]);
  assert.equal(leadTimeLabel(1440), "24 horas");
  assert.equal(leadTimeLabel(120), "2 horas");
});

test("calendar grid can start on Monday", () => {
  const days = buildMonthDays(new Date(2026, 10, 15), 1);
  assert.equal(days[0].getDay(), 1);
  assert.equal(startOfWeek(new Date(2026, 10, 29), 1).getDate(), 23);
  const bounds = periodBounds(new Date(2026, 10, 26), "week", 1);
  assert.equal(bounds.start.getDay(), 1);
  assert.equal(bounds.end.getDay(), 0);
});
