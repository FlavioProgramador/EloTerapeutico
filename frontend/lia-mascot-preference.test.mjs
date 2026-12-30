import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { readMascotVisible, setMascotVisible } from "./src/features/assistant/mascot-preference.ts";

const memory = new Map();
const events = [];
globalThis.window = {
  localStorage: {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  },
  dispatchEvent: (event) => events.push(event.type),
};

test("o mascote aparece por padrão e a escolha avisa as telas abertas", () => {
  assert.equal(readMascotVisible(), true);
  setMascotVisible(false);
  assert.equal(readMascotVisible(), false);
  setMascotVisible(true);
  assert.equal(readMascotVisible(), true);
  assert.equal(events.length, 2);
});

test("sem armazenamento no navegador, o mascote continua visível e nada quebra", () => {
  const storage = window.localStorage;
  window.localStorage = {
    getItem() {
      throw new Error("bloqueado");
    },
    setItem() {
      throw new Error("bloqueado");
    },
  };
  assert.doesNotThrow(() => setMascotVisible(false));
  assert.equal(readMascotVisible(), true);
  window.localStorage = storage;
});

test("só vê o mascote quem pode usar a Lia agora", async () => {
  const hook = await readFile("./src/features/assistant/companion/use-companion-available.ts", "utf8");
  assert.match(hook, /can\(activeMembership, "assistant\.use"\)/);
  assert.match(hook, /isAuthenticated && visible/);
  assert.match(hook, /configured && status\.data\.allowed/);
});

test("as animações da Lia só existem quando a pessoa aceita movimento", async () => {
  const css = await readFile("./src/app/lia.css", "utf8");
  const [before, after] = css.split("@media (prefers-reduced-motion: no-preference)");
  assert.ok(after);
  assert.doesNotMatch(before, /animation:/);
});
