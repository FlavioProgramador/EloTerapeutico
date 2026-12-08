import { expect, test } from "@playwright/test";

import { flows, loginAs } from "./flows-helpers";

// Fuso e idioma de quem usa o sistema: o runner do CI roda em UTC, e a agenda
// mostra os horários no fuso da clínica.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

test.describe("agendamento online", () => {
  test("pessoa nova pede um horário na página pública e a terapeuta confirma", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const suffix = Date.now().toString(36);
    const name = `Pessoa Fictícia ${suffix}`;
    // E-mail e celular únicos: a clínica reconhece paciente pelo final do telefone.
    const phone = `119${String(Date.now()).slice(-8)}`;

    // Lado público: sem login, num contexto separado do da terapeuta.
    const visitor = await browser.newContext();
    const booking = await visitor.newPage();
    await booking.goto(`/agendar/${flows.slug}`);
    const picker = booking.getByRole("region", { name: "Escolha o horário" });
    await expect(picker.getByRole("group", { name: "Dias da semana" })).toBeVisible({ timeout: 20_000 });

    const slot = picker.locator('[role="radiogroup"]:is([aria-label="Manhã"], [aria-label="Tarde"], [aria-label="Noite"]) [role="radio"]').first();
    await expect(slot).toBeVisible({ timeout: 15_000 });
    await slot.click();
    await picker.getByRole("button", { name: "Continuar" }).click();

    const details = booking.getByRole("region", { name: "Seus dados" });
    await details.getByLabel("Nome completo").fill(name);
    await details.getByLabel("E-mail").fill(`pessoa.${suffix}@example.test`);
    await details.getByLabel("Celular com DDD").fill(phone);
    await details.getByLabel(/Autorizo a clínica/).check();
    await details.getByRole("button", { name: "Pedir este horário" }).click();
    await expect(booking.getByText("O horário fica reservado enquanto a clínica confirma.")).toBeVisible({ timeout: 15_000 });
    await visitor.close();

    // Lado da clínica: o pedido aparece e é confirmado.
    await loginAs(page, "/dashboard/agenda/agendamento-online");
    const request = page.getByRole("listitem").filter({ hasText: name });
    await expect(request).toBeVisible({ timeout: 15_000 });
    await expect(request.getByText("Paciente novo")).toBeVisible();
    await request.getByRole("button", { name: "Confirmar" }).click();
    await expect(request).toBeHidden({ timeout: 15_000 });

    await page.getByText("Confirmados", { exact: true }).click();
    const confirmed = page.getByRole("listitem").filter({ hasText: name });
    await expect(confirmed.getByText("Confirmado", { exact: true })).toBeVisible({ timeout: 15_000 });
  });
});
