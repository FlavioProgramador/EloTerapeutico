import assert from "node:assert/strict";
import test from "node:test";

import { cardsGrid, lastCardSpan, metricSpan, metricsGrid } from "./src/features/dashboard/overview/layout.ts";

/** Colunas na largura pedida, lidas das classes (a maior largura que casa vence). */
function columns(classes, width) {
  let found = 1;
  for (const [prefix, min] of [["", 0], ["md:", 768], ["lg:", 1024], ["xl:", 1280]]) {
    const match = classes.split(" ").map((item) => new RegExp(`^${prefix}grid-cols-(\\d)$`).exec(item)).find(Boolean);
    if (match && width >= min) found = Number(match[1]);
  }
  return found;
}

/** Quantas colunas o cartão ocupa nessa largura. */
function span(classes, width, total) {
  if (classes === "max-lg:col-span-2") return width < 1024 ? 2 : 1;
  if (classes === "max-xl:col-span-2") return width < 1280 ? 2 : 1;
  if (classes === "md:max-xl:col-span-full") return width >= 768 && width < 1280 ? total : 1;
  assert.equal(classes, "");
  return 1;
}

for (const width of [375, 800, 1100, 1400]) {
  for (const count of [1, 2, 3, 4]) {
    test(`indicadores fecham a linha: ${count} em ${width}px`, () => {
      const total = columns(metricsGrid(count), width);
      const used = Array.from({ length: count }, (_, i) => span(metricSpan(i, count), width, total)).reduce((a, b) => a + b, 0);
      assert.equal(used % total, 0);
    });
  }
  for (const count of [1, 2, 3]) {
    test(`cartões de baixo fecham a linha: ${count} em ${width}px`, () => {
      const total = columns(cardsGrid(count), width);
      assert.equal((count - 1 + span(lastCardSpan(count), width, total)) % total, 0);
    });
  }
}
