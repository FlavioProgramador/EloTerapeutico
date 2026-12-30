import assert from "node:assert/strict";
import test from "node:test";

import { formatCpf, readyToSign } from "./src/features/communications/public/signature-form.ts";
import { canRequestSignature, signatureLabel } from "./src/features/documents/signature-rules.ts";

const form = { name: "Pessoa Fictícia", cpf: "529.982.247-25", accepted: true, method: "typed", drawn: false, codeSent: false, code: "" };

test("o botão só libera com nome completo, CPF e aceite", () => {
  assert.equal(readyToSign(form), true);
  assert.equal(readyToSign({ ...form, name: " Pessoa " }), false);
  assert.equal(readyToSign({ ...form, cpf: "529.982" }), false);
  assert.equal(readyToSign({ ...form, accepted: false }), false);
});

test("quem escolhe desenhar precisa ter desenhado", () => {
  assert.equal(readyToSign({ ...form, method: "drawn" }), false);
  assert.equal(readyToSign({ ...form, method: "drawn", drawn: true }), true);
});

test("depois do envio, exige os 6 dígitos", () => {
  assert.equal(readyToSign({ ...form, codeSent: true }), false);
  assert.equal(readyToSign({ ...form, codeSent: true, code: "123456" }), true);
});

test("CPF ganha pontuação enquanto a pessoa digita", () => {
  assert.equal(formatCpf("5299"), "529.9");
  assert.equal(formatCpf("52998224725"), "529.982.247-25");
  assert.equal(formatCpf("529982247259999"), "529.982.247-25");
});

test("documento assinado não aceita outro pedido", () => {
  const signature = { status: "signed", signer_role: "patient", signer_name: "", created_at: "", expires_at: "2027-01-10T12:00:00Z", signed_at: "2027-01-05T12:00:00Z" };
  assert.equal(canRequestSignature({ status: "completed", signature }), false);
  assert.equal(canRequestSignature({ status: "completed", signature: { ...signature, status: "declined" } }), true);
  assert.equal(canRequestSignature({ status: "completed", signature: null }), true);
  assert.equal(canRequestSignature({ status: "draft", signature: null }), false);
});

test("a lista diz a situação e o motivo da recusa", () => {
  const signature = { status: "pending", signer_role: "guardian", signer_name: "", created_at: "", expires_at: "2027-01-10T12:00:00Z" };
  assert.deepEqual(signatureLabel(signature), { text: "Aguardando assinatura", detail: "Até 10/01" });
  assert.deepEqual(signatureLabel({ ...signature, status: "declined", decline_reason: " Quero conversar " }), {
    text: "Assinatura recusada pelo responsável",
    detail: "Quero conversar",
  });
  assert.equal(signatureLabel({ ...signature, status: "signed", signed_at: "2027-01-05T12:00:00Z" }).text, "Assinado pelo responsável em 05/01");
});
