import { expect, test } from "@playwright/test";

import { flows, isoDate, loginAs, nextWorkdayOffset } from "./flows-helpers";

// Fuso e idioma de quem usa o sistema: o runner do CI roda em UTC, e a agenda
// mostra os horários no fuso da clínica.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

test.describe("agenda", () => {
  test("marca uma consulta, confirma e registra como realizada", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAs(page, "/dashboard/agenda");

    await page.getByRole("button", { name: "Nova consulta" }).click();
    const dialog = page.getByRole("dialog", { name: "Nova consulta" });
    await expect(dialog).toBeVisible();

    await dialog.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
    await dialog.getByRole("option", { name: new RegExp(flows.patient) }).click();
    // Próximo dia útil: numa sexta, "amanhã" cai no sábado, fora do expediente.
    const ahead = nextWorkdayOffset();
    await dialog.getByLabel("Data *").fill(isoDate(ahead));

    // O primeiro horário livre evita conflito quando o teste roda de novo.
    const freeSlot = dialog
      .getByRole("group", { name: "Horários livres sugeridos" })
      .getByRole("button")
      .first();
    await expect(freeSlot).toBeVisible({ timeout: 15_000 });
    const start = ((await freeSlot.textContent()) || "").trim().slice(0, 5);
    await freeSlot.click();
    await expect(dialog.getByLabel("Horário *")).toHaveValue(start);

    await dialog.getByRole("button", { name: "Agendar consulta" }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await page.getByRole("button", { name: "Dia", exact: true }).click();
    for (let step = 0; step < ahead; step += 1) {
      await page.getByRole("button", { name: "Próximo período" }).click();
    }
    const details = page.getByRole("dialog", { name: "Detalhes da consulta" });
    const situation = page.getByRole("combobox", { name: "Situação" });
    // Filtrar pela situação garante que o cartão é desta rodada: um horário
    // realizado numa rodada anterior volta a ficar livre e se sobrepõe.
    const session = page.getByRole("button", {
      name: new RegExp(`${start}.*${flows.patient}|${flows.patient}.*${start}`),
    });

    // Cada ação fecha o detalhe; reabre a sessão para a próxima.
    await situation.selectOption({ label: "Sem confirmação" });
    await session.click();
    await details.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(details).toBeHidden({ timeout: 15_000 });

    await situation.selectOption({ label: "Confirmada" });
    await session.click();
    await details.getByRole("button", { name: "Marcar realizada" }).click();
    await expect(details).toBeHidden({ timeout: 15_000 });

    await expect(session).toHaveCount(0, { timeout: 15_000 });
    await situation.selectOption({ label: "Realizada" });
    await expect(session.first()).toBeVisible({ timeout: 15_000 });

    // Da sessão realizada sai a declaração de comparecimento com a data dela.
    await session.first().click();
    await details.getByRole("link", { name: "Gerar declaração" }).click();
    await page.waitForURL(/\/dashboard\/documentos\?.*sessao=\d+/, { timeout: 60_000 });
    const issue = page.getByRole("dialog", { name: "Gerar documento" });
    await expect(issue.getByText(/Sessão:/)).toBeVisible({ timeout: 30_000 });
    await expect(issue.getByLabel(/^Template/)).toHaveValue(/.+/);
    await expect(issue.getByLabel(/^Template/).locator("option:checked")).toHaveText("Declaração de Comparecimento E2E");
  });

  test("resolve com um clique a sessão que passou sem desfecho", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAs(page, "/dashboard/agenda");

    // O seed deixa uma sessão de 29 dias atrás, às 7h, ainda "agendada": é a mais antiga da lista.
    const panel = page.getByRole("region", { name: /sem desfecho/ });
    await expect(panel).toBeVisible({ timeout: 30_000 });
    const title = panel.getByRole("heading");
    const before = Number(((await title.textContent()) || "").match(/\d+/)?.[0]);
    const missed = panel.getByRole("button", {
      name: new RegExp(`^Marcar falta de ${flows.patient} em .* 07:00$`),
    });
    await expect(missed).toBeVisible();

    await missed.click();

    await expect(missed).toHaveCount(0, { timeout: 15_000 });
    if (before > 1) await expect(title).toContainText(String(before - 1));
    else await expect(panel).toBeHidden();
  });
});
