import { expect, test, type Page } from "@playwright/test";

import { flows, isoDate, loginAs, ROLE_EMAILS } from "./flows-helpers";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

/** Abre o prontuário pela lista de pacientes, como a terapeuta faz, e devolve o endereço. */
async function openRecord(page: Page) {
  await loginAs(page, "/dashboard/patients");
  await page.getByRole("button", { name: `Abrir ações de ${flows.patient}` }).click();
  await page.getByRole("menuitem", { name: /prontuário/i }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(flows.patient) })).toBeVisible({ timeout: 15_000 });
  return new URL(page.url()).pathname;
}

test.describe("prontuário", () => {
  test("registra uma evolução, encontra na busca e corrige o texto", async ({ page }) => {
    test.setTimeout(120_000);
    const mark = `Registro ${Date.now()}`;
    await openRecord(page);

    await page.getByRole("button", { name: "Nova evolução" }).click();
    const form = page.getByRole("dialog", { name: "Nova Evolução" });
    const add = form.getByRole("button", { name: "Adicionar Registro" });
    // Sem texto não há o que registrar.
    await expect(add).toBeDisabled();
    await form.getByLabel("Data do Atendimento").fill(isoDate(0));
    await form.getByPlaceholder(/Registre a evolução clínica/).fill(`${mark}: texto fictício da sessão.`);
    await add.click();
    await expect(form).toBeHidden({ timeout: 15_000 });

    // Continua lá depois de recarregar: foi mesmo para o servidor.
    await page.reload();
    await page.getByPlaceholder("Buscar nas evoluções...").fill(mark);
    await expect(page.getByText("1 registro(s) localizado(s)")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: new RegExp(mark) }).click();
    const detail = page.getByRole("article").filter({ hasText: mark });
    await expect(detail).toBeVisible();

    await page.getByRole("button", { name: "Editar", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Editar Evolução" });
    await edit.getByPlaceholder(/Registre a evolução clínica/).fill(`${mark}: texto fictício corrigido.`);
    await edit.getByRole("button", { name: "Salvar Alterações" }).click();
    await expect(edit).toBeHidden({ timeout: 15_000 });
    await expect(detail).toContainText("texto fictício corrigido", { timeout: 15_000 });
    // A versão anterior fica guardada.
    await expect(page.getByText("1 versão(ões) anterior(es).")).toBeVisible({ timeout: 15_000 });
  });

  test("a recepção da clínica não abre o prontuário", async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    const path = await openRecord(page);

    const context = await browser.newContext({ baseURL, locale: "pt-BR" });
    try {
      const desk = await context.newPage();
      await loginAs(desk, "/dashboard", ROLE_EMAILS.receptionist);
      const refused = desk.waitForResponse((response) => /\/records\//.test(response.url()) && response.status() >= 400);
      await desk.goto(path);
      expect([403, 404]).toContain((await refused).status());
      await expect(desk.getByRole("heading", { name: "Não foi possível carregar o prontuário" })).toBeVisible({
        timeout: 20_000,
      });
      await expect(desk.getByText("Histórico de evoluções")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
