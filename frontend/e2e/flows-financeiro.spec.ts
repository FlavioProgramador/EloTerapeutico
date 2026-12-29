import { expect, test } from "@playwright/test";

import { flows, isoDate, loginAs } from "./flows-helpers";

// Fuso e idioma de quem usa o sistema: o runner do CI roda em UTC, e a agenda
// mostra os horários no fuso da clínica.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

test.describe("financeiro", () => {
  test("registra uma receita da paciente e dá baixa no pagamento", async ({ page }) => {
    test.setTimeout(120_000);
    const description = `Sessão E2E ${Date.now()}`;
    await loginAs(page, "/dashboard/financeiro");

    await page.getByRole("button", { name: "Nova receita" }).click();
    const form = page.getByRole("dialog", { name: "Nova transação" });
    await expect(form).toBeVisible();
    await form.getByLabel(/^Valor/).fill("180,00");
    await form.getByLabel(/^Vencimento/).fill(isoDate(0)); // a tela mostra só o mês atual
    await form.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
    await form.getByRole("option", { name: new RegExp(flows.patient) }).click();
    await form.getByLabel(/^Descrição/).fill(description);
    await form.getByRole("button", { name: "Registrar receita" }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });

    const actions = page.getByRole("button", { name: `Abrir ações para ${description} de ${flows.patient}` });
    await expect(actions).toBeVisible({ timeout: 15_000 });
    await actions.click();
    await page
      .getByRole("menu", { name: `Ações da transação: ${description}` })
      .getByRole("menuitem", { name: "Marcar como Pago" })
      .click();

    const confirm = page.getByRole("dialog", { name: "Confirmar Pagamento" });
    await confirm.getByLabel("Meio de pagamento").selectOption("pix");
    await confirm.getByRole("button", { name: "Confirmar" }).click();
    await expect(confirm).toBeHidden({ timeout: 15_000 });

    await page.getByRole("radio", { name: "Pagos" }).click();
    await expect(
      page.getByRole("button", { name: `Abrir ações para ${description} de ${flows.patient}` }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("radio", { name: "Pendentes" }).click();
    await expect(page.getByText(description)).toHaveCount(0, { timeout: 15_000 });
  });
});
