import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

import { GRACE_PERIOD_HREF, gracePeriodMessage } from "./src/features/billing/grace-period.ts";

test("o aviso diz até quando o acesso continua", () => {
  assert.equal(
    gracePeriodMessage(new Date(2026, 11, 28, 10, 0).toISOString()),
    "Ainda não recebemos o pagamento da sua assinatura. Seu acesso continua até 28/12/2026.",
  );
});

test("sem data, o aviso ainda pede a regularização", () => {
  assert.equal(
    gracePeriodMessage(null),
    "Ainda não recebemos o pagamento da sua assinatura. Regularize para não perder o acesso.",
  );
});

test("o botão do aviso leva a uma página que existe", () => {
  assert.ok(existsSync(new URL(`./src/app${GRACE_PERIOD_HREF}/page.tsx`, import.meta.url)));
});
