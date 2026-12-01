import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { brandStyle, contrastRatio, readableOn } from "./src/features/agenda/public/booking-brand.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("o texto sobre a cor da clínica é sempre legível", () => {
  for (const color of ["#000000", "#FFFFFF", "#7C3AED", "#FFD400", "#808080", "#22C55E", "#EF4444"]) {
    assert.ok(contrastRatio(color, readableOn(color)) >= 4.5, color);
  }
});

test("cor inválida nunca vira CSS", () => {
  assert.deepEqual(brandStyle("red; background:url(x)", "#12"), {});
  assert.deepEqual(brandStyle(undefined, ""), {});
  assert.deepEqual(brandStyle("#7C3AED", ""), { "--clinic": "#7C3AED", "--on-clinic": "#FFFFFF", "--clinic-band": "#7C3AED" });
  assert.deepEqual(brandStyle("", "#444CE7"), { "--clinic-band": "#444CE7" });
});

test("o código pedido vale só para o telefone que o recebeu", () => {
  const page = read("./src/features/agenda/public/public-booking.tsx");
  assert.match(page, /sentTo === digits/);
  assert.match(page, /autoComplete="one-time-code"/);
});

test("o aviso de cancelamento só vale para uma sessão", () => {
  const modal = read("./src/features/agenda/components/appointment-detail-modal.tsx");
  assert.match(modal, /cancelling === "occurrence" && Boolean\(whatsapp/);
});

test("a tela explica a exigência de modelo da Meta", () => {
  assert.match(read("./src/features/settings/sections/whatsapp-section.tsx"), /A Meta só entrega mensagens iniciadas pela clínica quando usam um modelo aprovado/);
});

test("as variáveis da clínica não usam nomes do tema do app", () => {
  const theme = readFileSync(new URL("./src/app/orange-theme.css", import.meta.url), "utf8");
  for (const name of Object.keys(brandStyle("#7C3AED", "#444CE7"))) {
    assert.ok(!theme.includes(`${name}:`), `${name} já existe no tema`);
  }
});
