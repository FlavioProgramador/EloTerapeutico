import assert from "node:assert/strict";
import test from "node:test";

import { isMercadoPagoUrl, tokenFromLink } from "./src/features/financeiro/payment-checkout.ts";

test("o token sai do link público de pagamento", () => {
  assert.equal(tokenFromLink("http://localhost:3010/comunicacoes/acao/abc_-1"), "abc_-1");
  assert.equal(tokenFromLink("https://elo.test/outra/abc"), null);
  assert.equal(tokenFromLink("nada"), null);
});

test("só o Mercado Pago é aberto", () => {
  for (const url of ["https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=x", "https://sandbox.mercadopago.com.br/x", "https://mercadopago.com/x"]) {
    assert.equal(isMercadoPagoUrl(url), true, url);
  }
  for (const url of ["http://www.mercadopago.com.br/x", "https://mercadopago.com.br.evil.test/x", "https://xmercadopago.com.br/x", "javascript:alert(1)", ""]) {
    assert.equal(isMercadoPagoUrl(url), false, url);
  }
});
