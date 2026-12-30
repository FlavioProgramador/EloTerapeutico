import { expect, test } from "@playwright/test";

import { loginAs } from "./flows-helpers";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

test("paciente pede um horário pelo portal e a clínica confirma", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    baseURL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 390, height: 844 },
  });
  try {
    const portal = await context.newPage();
    const token = `${process.env.E2E_FLOWS_PASSWORD}-marcar-${info.retry}`;
    await portal.goto(`/portal/entrar?token=${encodeURIComponent(token)}`);
    const booking = portal.getByRole("region", { name: "Nova sessão" });
    await booking.getByRole("button", { name: "Marcar sessão" }).click({ timeout: 20_000 });
    // A semana seguinte sempre tem horários no seed.
    await expect(booking.getByRole("button", { name: "Próxima semana" })).toBeEnabled({ timeout: 15_000 });
    await booking.getByRole("button", { name: "Próxima semana" }).click();
    await booking.getByRole("group", { name: /^Horários de/ }).getByRole("button").last().click({ timeout: 15_000 });
    await booking.getByLabel(/^Recado/).fill("Pedido fictício do portal.");
    await booking.getByRole("button", { name: "Pedir este horário" }).click();
    await expect(booking.getByText(/^Pedido enviado/)).toBeVisible({ timeout: 15_000 });
    const requests = portal.getByRole("region", { name: "Pedidos de horário" });
    await expect(requests.getByText("Aguardando a clínica")).toBeVisible();
    expect(await portal.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await loginAs(page, "/dashboard/agenda/agendamento-online");
    const request = page.getByRole("listitem").filter({ hasText: `Marcação Fictícia ${info.retry}` }).filter({ hasText: "Pedido fictício do portal." });
    await request.getByRole("button", { name: /confirmar/i }).click({ timeout: 20_000 });
    await expect(request).toHaveCount(0, { timeout: 15_000 });

    await portal.reload();
    await expect(portal.getByRole("region", { name: "Próximas sessões" })).toBeVisible({ timeout: 15_000 });
    await expect(requests).toHaveCount(0);
  } finally {
    await context.close();
  }
});
