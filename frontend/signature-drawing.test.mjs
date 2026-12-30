import assert from "node:assert/strict";
import test from "node:test";

import { extendStroke, isSigned, MAX_POINTS, MAX_STROKES, pointIn, startStroke, strokePath } from "./src/lib/signature-drawing.ts";

const blank = { strokes: [], width: 300, height: 160 };
const box = { left: 10, top: 20, width: 300, height: 160 };

test("o ponto fica no quadro e na escala em que o desenho começou", () => {
  assert.deepEqual(pointIn({ x: 160, y: 100 }, box, blank), [150, 80]);
  assert.deepEqual(pointIn({ x: -50, y: 900 }, box, blank), [0, 160]);
  // Celular girado no meio: o quadro dobrou de largura.
  assert.deepEqual(pointIn({ x: 310, y: 100 }, { ...box, width: 600 }, blank), [150, 80]);
});

test("traço ignora tremida e não altera o desenho anterior", () => {
  const started = startStroke(blank, [10, 10]);
  assert.equal(extendStroke(started, [10.5, 10.5]), started);
  const drawn = extendStroke(started, [80, 10]);
  assert.deepEqual(drawn.strokes, [[[10, 10], [80, 10]]]);
  assert.deepEqual(blank.strokes, []);
  assert.equal(extendStroke(blank, [1, 1]), blank);
});

test("um toque sem querer não é assinatura", () => {
  assert.equal(isSigned(null), false);
  assert.equal(isSigned(startStroke(blank, [10, 10])), false);
  assert.equal(isSigned({ ...blank, strokes: [[[10, 10], [30, 10]]] }), false);
  assert.equal(isSigned({ ...blank, strokes: [[[10, 10], [60, 10]]] }), true);
});

test("o desenho para antes dos limites do servidor", () => {
  const many = { ...blank, strokes: Array.from({ length: MAX_STROKES }, () => [[1, 1]]) };
  assert.equal(startStroke(many, [5, 5]), many);
  const long = { ...blank, strokes: [Array.from({ length: MAX_POINTS }, () => [1, 1])] };
  assert.equal(extendStroke(long, [90, 90]), long);
  assert.ok(MAX_STROKES <= 200 && MAX_POINTS <= 4000);
});

test("caminho do traço: ponto, reta e curva", () => {
  assert.equal(strokePath([]), "");
  assert.equal(strokePath([[1, 2]]), "M1 2h0.1");
  assert.equal(strokePath([[1, 2], [3, 4]]), "M1 2L3 4");
  assert.equal(strokePath([[0, 0], [10, 0], [20, 10], [30, 10]]), "M0 0Q10 0 15 5Q20 10 30 10");
});
