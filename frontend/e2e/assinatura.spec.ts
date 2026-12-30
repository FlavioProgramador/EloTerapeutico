import { expect, test } from "@playwright/test";

import { isoDate, loginAs } from "./flows-helpers";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

/**
 * Roda contra um backend próprio (backend_assinatura.py): exige assinatura e troca o Asaas
 * por respostas falsas. Nenhuma chamada sai para a internet.
 */
const BACKEND = process.env.E2E_BILLING_BACKEND_URL || "http://127.0.0.1:8001";
const PLAN = "Plano Assinatura E2E";

test("teste vencido bloqueia, a pessoa contrata com Pix e o aviso de pagamento libera", async ({ page, request }, info) => {
  test.setTimeout(150_000);
  await loginAs(page, "/dashboard", `assinatura-${info.retry}-e2e@example.test`);

  // Teste gratuito vencido: a área interna não abre.
  await expect(page).toHaveURL(/\/(billing\/expired|planos)/, { timeout: 20_000 });
  await page.goto("/dashboard/patients");
  await expect(page).toHaveURL(/\/(billing\/expired|planos)/, { timeout: 20_000 });

  await page.goto("/checkout?plan=plano-assinatura-e2e&interval=MONTHLY");
  const review = page.getByRole("button", { name: "Revisar contratação" });
  await expect(review).toBeDisabled({ timeout: 20_000 });
  await page.getByLabel("Nome para cobrança").fill("Pessoa Fictícia");
  // CPF de exemplo, válido só no dígito verificador.
  await page.getByLabel("CPF ou CNPJ").fill("52998224725");
  await page.getByLabel("Telefone").fill("21999990000");
  await page.getByRole("button", { name: /^Pix/i }).click();
  await review.click();
  await expect(page.getByText(/R\$\s99,90/).first()).toBeVisible({ timeout: 15_000 });

  const created = page.waitForResponse(
    (response) => response.url().includes("/billing/checkout/create") && response.status() === 201,
  );
  await page.getByRole("button", { name: "Confirmar contratação" }).click();
  const checkout = (await (await created).json()) as { order: { public_id: string } };
  await expect(page.getByRole("heading", { name: "Contratação criada com segurança" })).toBeVisible({ timeout: 15_000 });

  // Contratar não basta: sem o aviso do Asaas, continua bloqueado.
  await page.goto("/dashboard/patients");
  await expect(page).not.toHaveURL(/\/dashboard\/patients/, { timeout: 20_000 });

  // Mesmo id que o Asaas falso devolveu (backend_assinatura.py).
  const paymentId = `pay_9990_${checkout.order.public_id}`;
  const event = {
    id: `evt_${paymentId}`,
    event: "PAYMENT_CONFIRMED",
    payment: {
      id: paymentId,
      subscription: paymentId.replace("pay_", "sub_"),
      value: 99.9,
      billingType: "PIX",
      // No dia da clínica: em UTC, à noite já seria amanhã, e o acesso só começaria lá.
      confirmedDate: isoDate(0),
    },
  };
  const webhook = (token: string) =>
    request.post(`${BACKEND}/api/v1/billing/webhooks/asaas/`, { data: event, headers: { "asaas-access-token": token } });

  // Aviso sem o segredo não libera nada.
  expect((await webhook("token-errado")).status()).toBe(403);
  await page.goto("/dashboard/patients");
  await expect(page).not.toHaveURL(/\/dashboard\/patients/, { timeout: 20_000 });

  expect((await webhook(process.env.ASAAS_WEBHOOK_TOKEN ?? "")).ok()).toBe(true);
  await page.goto("/dashboard/assinatura");
  await expect(page.getByRole("heading", { name: PLAN })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Acesso liberado")).toBeVisible();
  await page.goto("/dashboard/patients");
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(/\/dashboard\/patients/);

  // Cancelar a renovação mantém o acesso já pago, e dá para voltar atrás.
  await page.goto("/dashboard/assinatura");
  await page.getByRole("button", { name: "Cancelar no fim do período" }).click();
  await page.getByRole("button", { name: "Cancelar renovação" }).click();
  await expect(page.getByText("Cancelamento agendado", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Acesso liberado")).toBeVisible();
  await page.getByRole("button", { name: "Retomar renovação" }).click();
  await expect(page.getByText("Renovação retomada com sucesso.")).toBeVisible({ timeout: 15_000 });
});
