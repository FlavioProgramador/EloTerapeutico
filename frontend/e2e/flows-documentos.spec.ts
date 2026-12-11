import { expect, test } from "@playwright/test";

import { flows, loginAs } from "./flows-helpers";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

const TEMPLATE = "Declaração Fictícia E2E";

/** Resposta final da ação (o Next pode responder antes com um redirecionamento de barra). */
function finalResponse(action: string) {
  return (response: { url(): string; status(): number; request(): { method(): string } }) =>
    response.url().includes(`/${action}`) &&
    response.request().method() === "POST" &&
    (response.status() < 300 || response.status() >= 400);
}

test.describe("documentos", () => {
  test("gera o PDF, envia à paciente e ela baixa pelo link", async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    const title = `Declaração E2E ${Date.now()}`;
    await loginAs(page, "/dashboard/documentos?tab=generated");

    // Emite o documento a partir do modelo fictício.
    await page.getByRole("button", { name: "Gerar documento" }).click();
    const form = page.getByRole("dialog", { name: "Gerar documento" });
    await expect(form).toBeVisible();
    await form.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
    await form.getByRole("option", { name: new RegExp(flows.patient) }).click();
    await form.getByLabel(/^Template/).selectOption({ label: TEMPLATE });
    await form.getByLabel("Título do documento").fill(title);
    await form.getByRole("button", { name: "Gerar PDF" }).click();
    await expect(form).toBeHidden({ timeout: 30_000 });

    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row.getByText("Não enviado")).toBeVisible({ timeout: 15_000 });

    // Envia por e-mail para o cadastro da paciente.
    const send = row.getByRole("button", { name: `Enviar ${title} ao paciente` });
    await send.click();
    const menu = page.getByRole("menu", { name: `Enviar ${title} ao paciente` });
    const emailed = page.waitForResponse(finalResponse("send-email"));
    await menu.getByRole("menuitem", { name: /Enviar por e-mail/ }).click();
    expect((await emailed).status()).toBe(202);
    await expect(page.getByText("Documento enviado por e-mail.")).toBeVisible();
    await expect(row.getByText(/Enviado em/)).toBeVisible({ timeout: 15_000 });
    await expect(row.getByText("Ainda não baixou")).toBeVisible();

    // Copia o link (o mesmo que iria por WhatsApp).
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await send.click();
    const shared = page.waitForResponse(finalResponse("share-link"));
    await menu.getByRole("menuitem", { name: /Copiar link/ }).click();
    const sharedResponse = await shared;
    expect(sharedResponse.status()).toBe(200);
    const { url } = (await sharedResponse.json()) as { url: string };
    await expect(page.getByText("Link copiado. Vale 72 horas.")).toBeVisible();
    const token = url.split("/comunicacoes/acao/")[1];
    expect(token).toBeTruthy();

    // A paciente abre o link sem conta no Elo e baixa o PDF.
    const patientContext = await browser.newContext({ baseURL, locale: "pt-BR" });
    try {
      const patientPage = await patientContext.newPage();
      await patientPage.goto(`/comunicacoes/acao/${token}`);
      await expect(patientPage.getByRole("heading", { name: "Documento disponível" })).toBeVisible({
        timeout: 15_000,
      });
      await expect(patientPage.getByText(title)).toBeVisible();
      const download = patientPage.waitForEvent("download");
      await patientPage.getByRole("link", { name: "Baixar documento" }).click();
      expect((await download).suggestedFilename()).toMatch(/^documento-.+\.pdf$/);

      // Baixa de novo enquanto o link vale.
      await patientPage.goto(`/comunicacoes/acao/${token}`);
      await expect(patientPage.getByRole("link", { name: "Baixar documento" })).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await patientContext.close();
    }

    // A terapeuta vê que a paciente baixou.
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("row").filter({ hasText: title }).getByText(/Baixado em/),
    ).toBeVisible({ timeout: 15_000 });

    // Filtros pela situação com o paciente.
    const delivery = page.getByLabel("Filtrar pela situação com o paciente");
    await delivery.selectOption({ label: "Não enviados" });
    await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(0, { timeout: 15_000 });
    await delivery.selectOption({ label: "Baixados" });
    await expect(page.getByRole("row").filter({ hasText: title })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Limpar filtros" }).first().click();
    await expect(delivery).toHaveValue("");
  });

  test("seleciona documentos prontos e envia de uma vez", async ({ page }) => {
    test.setTimeout(120_000);
    const title = `Lote E2E ${Date.now()}`;
    await loginAs(page, "/dashboard/documentos?tab=generated");

    await page.getByRole("button", { name: "Gerar documento" }).click();
    const form = page.getByRole("dialog", { name: "Gerar documento" });
    await form.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
    await form.getByRole("option", { name: new RegExp(flows.patient) }).click();
    await form.getByLabel(/^Template/).selectOption({ label: TEMPLATE });
    await form.getByLabel("Título do documento").fill(title);
    await form.getByRole("button", { name: "Gerar PDF" }).click();
    await expect(form).toBeHidden({ timeout: 30_000 });

    const row = page.getByRole("row").filter({ hasText: title });
    await row.getByRole("checkbox", { name: `Selecionar ${title}` }).check();
    const bar = page.getByRole("region", { name: "Documentos selecionados" });
    await expect(bar.getByText("1 selecionado")).toBeVisible();

    const batch = page.waitForResponse(finalResponse("send-email-batch"));
    await bar.getByRole("button", { name: "Enviar por e-mail" }).click();
    expect((await batch).status()).toBe(200);
    await expect(page.getByText("1 documento enviado por e-mail.")).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(row.getByText(/Enviado em/)).toBeVisible({ timeout: 15_000 });
  });
});
