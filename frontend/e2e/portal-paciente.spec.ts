import { expect, test } from "@playwright/test";

import { flows } from "./flows-helpers";

// O paciente costuma usar o celular.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 390, height: 844 } });

/** Cada tentativa usa um paciente do seed: o link vale uma vez e as respostas mudam os dados. */
function portalLink(attempt: number) {
  const secret = process.env.E2E_FLOWS_PASSWORD ?? "";
  expect(secret, "rode seed-flows.py antes (E2E_FLOWS_PASSWORD)").toBeTruthy();
  return `/portal/entrar?token=${encodeURIComponent(`${secret}-portal-${attempt}`)}`;
}

test.describe("portal do paciente", () => {
  test("pedir o link responde igual para e-mail cadastrado ou não", async ({ page }) => {
    for (const email of ["portal-0-e2e@example.test", "ninguem-e2e@example.test"]) {
      await page.goto("/portal");
      await page.getByLabel(/e-mail/i).fill(email);
      await page.getByRole("button", { name: "Receber link de acesso" }).click();
      await expect(page.getByRole("heading", { name: "Confira seu e-mail" })).toBeVisible({ timeout: 15_000 });
    }
  });

  test("sem entrar, o painel volta para a tela de acesso", async ({ page }) => {
    await page.goto("/portal/inicio");
    await expect(page).toHaveURL(/\/portal\/?\?sessao=encerrada/, { timeout: 15_000 });
  });

  test("entra pelo link, confirma a sessão, responde o formulário e sai", async ({ page, context }, info) => {
    test.setTimeout(120_000);
    const link = portalLink(info.retry);
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Olá, Portal" })).toBeVisible({ timeout: 20_000 });
    expect(page.url()).not.toContain("token");
    // O JavaScript da página não enxerga a sessão.
    expect(await page.evaluate(() => document.cookie)).not.toContain("elo_portal");

    const sessions = page.getByRole("region", { name: "Próximas sessões" });
    const charges = page.getByRole("region", { name: "Cobranças em aberto" });
    const forms = page.getByRole("region", { name: "Formulários para responder" });
    await expect(charges.getByText(/R\$\s180,00/)).toBeVisible();
    // Sem Mercado Pago conectado, não aparece botão de pagar.
    await expect(charges.getByText("Combine o pagamento com a clínica.")).toBeVisible();
    // De outra pessoa da mesma clínica, nada.
    await expect(page.getByText(flows.patient)).toHaveCount(0);

    await sessions.getByRole("button", { name: "Confirmar ou remarcar" }).click();
    await page.getByRole("button", { name: "Confirmo minha presença" }).click();
    await expect(page.getByRole("heading", { name: "Presença confirmada" })).toBeVisible({ timeout: 15_000 });

    await page.goto("/portal/inicio");
    await expect(sessions.getByText(/Você confirmou/)).toBeVisible({ timeout: 15_000 });

    await forms.getByRole("button", { name: "Responder" }).click();
    await page.getByRole("button", { name: /Começar/ }).click();
    await expect(page.getByRole("heading", { name: "Como foi a sua semana?" })).toBeVisible();
    await page.getByRole("textbox").fill("Resposta fictícia do teste.");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByRole("heading", { name: "Confira antes de enviar" })).toBeVisible();
    await page.getByRole("button", { name: "Enviar respostas" }).click();
    await expect(page.getByRole("heading", { name: "Tudo certo, obrigado!" })).toBeVisible({ timeout: 15_000 });

    // Respondido, sai da lista de pendências.
    await page.goto("/portal/inicio");
    await expect(sessions).toBeVisible({ timeout: 15_000 });
    await expect(forms).toHaveCount(0);

    await page.getByRole("button", { name: "Sair" }).click();
    await expect(page).toHaveURL(/\/portal\/?\?sessao=encerrada/, { timeout: 15_000 });
    expect((await context.cookies()).filter((cookie) => cookie.name === "elo_portal")).toEqual([]);

    // O link do e-mail vale uma vez só.
    await page.goto(link);
    await expect(page.getByText(/já foi usado/)).toBeVisible({ timeout: 15_000 });
  });
});
