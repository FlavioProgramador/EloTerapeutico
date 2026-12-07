import assert from "node:assert/strict";
import test from "node:test";

import { fillRows } from "./src/features/landing/modules/grid.ts";

const rows = (spans, columns = 3) => {
  const out = [];
  let row = 0;
  for (const span of spans) {
    row += span;
    assert.ok(row <= columns, `linha passou de ${columns}: ${spans}`);
    if (row === columns) {
      out.push(row);
      row = 0;
    }
  }
  assert.equal(row, 0, `linha incompleta: ${spans}`);
  return out.length;
};

test("toda linha fecha, para qualquer número de cartões", () => {
  for (let count = 1; count <= 14; count += 1) {
    for (const pattern of [[1], [2, 1], [1, 2, 1], [2, 2, 1]]) {
      const wants = Array.from({ length: count }, (_, i) => pattern[i % pattern.length]);
      rows(fillRows(wants));
    }
  }
});

test("só estica quando precisa", () => {
  assert.deepEqual(fillRows([1, 1, 1, 1, 1, 1]), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(fillRows([2, 1, 1, 1, 1]), [2, 1, 1, 1, 1]);
  assert.deepEqual(fillRows([1, 1, 1, 1]), [1, 1, 1, 3]);
  assert.deepEqual(fillRows([1, 1, 2]), [1, 2, 3]);
  assert.deepEqual(fillRows([]), []);
});
