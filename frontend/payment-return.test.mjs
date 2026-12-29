import assert from "node:assert/strict";
import test from "node:test";

import { rememberPayment, takePaymentPath } from "./src/features/communications/public/payment-return.ts";

const TOKEN = "token-ficticio_0123456789";

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

test("na volta, a cobrança em andamento reabre uma vez só", () => {
  const store = memory();
  rememberPayment(TOKEN, () => store);
  assert.equal(takePaymentPath(() => store), `/comunicacoes/acao/${TOKEN}?retorno=1`);
  assert.equal(takePaymentPath(() => store), null);
});

test("em outra aba ou com valor estranho não há para onde voltar", () => {
  assert.equal(takePaymentPath(() => memory()), null);
  const store = memory();
  rememberPayment("../../dashboard", () => store);
  assert.equal(takePaymentPath(() => store), null);
});

test("navegador sem armazenamento não impede o pagamento", () => {
  const blocked = () => {
    throw new Error("SecurityError");
  };
  assert.doesNotThrow(() => rememberPayment(TOKEN, blocked));
  assert.equal(takePaymentPath(blocked), null);
});
