import assert from "node:assert/strict";
import test from "node:test";

import { slotsByDay } from "./src/features/patient-portal/portal-slots.ts";

test("agrupa os horários por dia, na ordem recebida", () => {
  const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
  const days = slotsByDay([at(30, 9), at(30, 21), at(31, 9)]);
  assert.deepEqual(days.map((day) => [day.key, day.slots.length]), [["2026-12-30", 2], ["2026-12-31", 1]]);
  assert.equal(days[0].label, "Quarta-feira, 30 de dezembro");
  assert.deepEqual([days[1].short, days[1].number], ["qui", 31]);
  assert.deepEqual(slotsByDay([]), []);
});
