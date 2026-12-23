import test from "node:test";
import assert from "node:assert/strict";

import { pendingMessages, recipientName, sendAll, toEmail } from "./src/features/assistant/bulk-messages.ts";

const message = (id, extra = {}) => ({
  id,
  kind: "mensagem",
  title: "Lembrete de pagamento",
  summary: [`Para: Paciente Fictícia ${id}`, "Em atraso: R$ 100,00 em 1 cobrança"],
  payload: { patient_id: 1, channel: "whatsapp_manual", body: "Olá, tudo bem?" },
  target: null,
  status: "proposed",
  ...extra,
});

test("só mensagens ainda não confirmadas entram no lote", () => {
  const actions = [message("a"), message("b", { status: "done" }), message("c", { status: "dismissed" }), message("d", { kind: "cobrar" })];
  assert.deepEqual(pendingMessages(actions).map((item) => item.id), ["a"]);
  assert.deepEqual(pendingMessages(undefined), []);
});

test("no envio por e-mail o canal muda e o texto editado continua", () => {
  const email = toEmail(message("a", { payload: { patient_id: 1, channel: "whatsapp_manual", body: "Texto editado" } }));
  assert.equal(email.payload.channel, "email");
  assert.equal(email.payload.body, "Texto editado");
  assert.equal(email.payload.subject, "Mensagem do consultório");
  assert.equal(recipientName(email), "Paciente Fictícia a");
});

test("uma falha não impede as outras e volta com o motivo", async () => {
  const sent = [];
  const progress = [];
  const failures = await sendAll(
    [message("a"), message("b"), message("c", { payload: { body: " " } }), message("d")],
    async (action) => {
      if (action.id === "b") throw new Error("sem e-mail");
      sent.push(action.id);
    },
    (error) => error.message,
    (done) => progress.push(done),
  );
  assert.deepEqual(sent, ["a", "d"]);
  assert.deepEqual(failures.map((item) => [item.id, item.reason]), [["b", "sem e-mail"], ["c", "A mensagem está vazia."]]);
  assert.deepEqual(progress, [1, 2, 3, 4]);
});
