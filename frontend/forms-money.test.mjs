import assert from "node:assert/strict";
import test from "node:test";

import { formatBRL, maskMoneyTyping, moneyError, parseMoney, toApiMoney, toInputMoney } from "./src/lib/money.ts";
import { foldSearch, isValidCpf, isValidEmail, isValidPhone, maskCpf, maskPhone } from "./src/lib/masks.ts";

test("parseMoney entende o jeito brasileiro e o da API", () => {
  assert.equal(parseMoney("1.200,00"), 1200);
  assert.equal(parseMoney("R$ 1.234,56"), 1234.56);
  assert.equal(parseMoney("150"), 150);
  assert.equal(parseMoney("150,5"), 150.5);
  assert.equal(parseMoney("1234.56"), 1234.56);
  assert.equal(parseMoney("1.234"), 1234);
  assert.equal(parseMoney("1,234.56"), 1234.56);
  assert.equal(parseMoney("abc"), null);
  assert.equal(parseMoney(""), null);
});

test("o bug antigo não volta: 1.200,00 vai para a API como 1200.00", () => {
  assert.equal(toApiMoney("1.200,00"), "1200.00");
  assert.equal(toInputMoney("1200.00"), "1.200,00");
  assert.equal(toInputMoney(""), "");
});

test("máscara de digitação preenche pela direita", () => {
  assert.equal(maskMoneyTyping("1"), "0,01");
  assert.equal(maskMoneyTyping("15000"), "150,00");
  assert.equal(maskMoneyTyping("R$ 1.234,5"), "123,45");
  assert.equal(maskMoneyTyping(""), "");
  assert.equal(maskMoneyTyping("99999999999999"), "9.999.999,99");
});

test("mensagens de validação de dinheiro", () => {
  assert.equal(moneyError("150,00"), null);
  assert.match(moneyError(""), /Informe/);
  assert.equal(moneyError("", { required: false }), null);
  assert.match(moneyError("0,00"), /maior que zero/);
  assert.match(formatBRL(1234.5), /1\.234,50/);
});

test("CPF, telefone e e-mail", () => {
  assert.equal(isValidCpf("529.982.247-25"), true);
  assert.equal(isValidCpf("111.111.111-11"), false);
  assert.equal(isValidCpf("529.982.247-24"), false);
  assert.equal(maskCpf("52998224725"), "529.982.247-25");
  assert.equal(isValidPhone("(11) 91234-5678"), true);
  assert.equal(isValidPhone("(11) 1234-5678"), true);
  assert.equal(isValidPhone("(11) 81234-5678"), false);
  assert.equal(maskPhone("11912345678"), "(11) 91234-5678");
  assert.equal(isValidEmail("pessoa@exemplo.com.br"), true);
  assert.equal(isValidEmail("pessoa@exemplo"), false);
  assert.equal(foldSearch("  João Ávila "), "joao avila");
});
