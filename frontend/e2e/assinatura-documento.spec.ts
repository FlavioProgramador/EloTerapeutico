import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { flows, loginAs } from "./flows-helpers";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

/** O código sai por e-mail; o backend de teste grava os e-mails nesta pasta. */
function lastCode(): string {
  const folder = process.env.E2E_MAIL_DIR ?? "";
  expect(folder, "defina E2E_MAIL_DIR").toBeTruthy();
  const newest = readdirSync(folder)
    .map((name) => join(folder, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const codes = readFileSync(newest, "utf8").match(/^\d{6}\r?$/gm) ?? [];
  expect(codes.length).toBeGreaterThan(0);
  return codes[codes.length - 1].trim();
}

/** Rabisco no quadro de assinatura, com o mouse. */
async function draw(page: Page, label: string) {
  const pad = page.getByRole("img", { name: new RegExp(`^${label}`) });
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error("quadro de assinatura fora da tela");
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(0.15, 0.7));
  await page.mouse.down();
  for (const [x, y] of [[0.25, 0.2], [0.35, 0.7], [0.45, 0.3], [0.55, 0.7], [0.8, 0.4]]) {
    await page.mouse.move(...at(x, y), { steps: 6 });
  }
  await page.mouse.up();
  await expect(page.getByRole("img", { name: `${label}: desenhada` })).toBeVisible();
}

/** Emite o PDF e pede a assinatura copiando o link, como quem vai mandar por WhatsApp. */
async function askForSignature(page: Page, title: string): Promise<{ url: string; row: Locator }> {
  await loginAs(page, "/dashboard/documentos?tab=generated");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Gerar documento" }).click();
  const form = page.getByRole("dialog", { name: "Gerar documento" });
  await form.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
  await form.getByRole("option", { name: new RegExp(flows.patient) }).click();
  await form.getByLabel(/^Template/).selectOption({ label: "Declaração Fictícia E2E" });
  await form.getByLabel("Título do documento").fill(title);
  await form.getByRole("button", { name: "Gerar PDF" }).click();
  await expect(form).toBeHidden({ timeout: 30_000 });

  const row = page.getByRole("row").filter({ hasText: title });
  // Gerar o PDF não é assinar.
  await expect(row.getByText(/Assinado/)).toHaveCount(0);
  await row.getByRole("button", { name: `Pedir assinatura de ${title}` }).click();
  const answered = page.waitForResponse((response) => response.url().includes("request-signature") && response.status() === 200);
  await page.getByRole("dialog", { name: "Pedir assinatura" }).getByRole("button", { name: "Copiar link" }).click();
  const { url } = (await (await answered).json()) as { url: string };
  await expect(row.getByText("Aguardando assinatura")).toBeVisible({ timeout: 15_000 });
  return { url: new URL(url).pathname, row };
}

test.describe("assinatura de documento", () => {
  test("a paciente lê, confirma com o código e as duas partes baixam a versão assinada", async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    const title = `Contrato E2E ${Date.now()}`;
    const { url, row } = await askForSignature(page, title);

    // A paciente, no celular e sem conta no Elo.
    const context = await browser.newContext({ baseURL, locale: "pt-BR", viewport: { width: 390, height: 844 } });
    try {
      const patient = await context.newPage();
      await patient.goto(url);
      await expect(patient.getByRole("heading", { name: title })).toBeVisible({ timeout: 15_000 });
      // Antes de abrir o documento, não há o que preencher.
      await expect(patient.getByLabel("Nome completo")).toHaveCount(0);
      const read = patient.getByRole("link", { name: "Ler o documento" });
      const pdf = await context.request.get((await read.getAttribute("href")) ?? "");
      expect(pdf.headers()["content-type"]).toContain("application/pdf");
      await read.click();

      await patient.getByLabel("Nome completo").fill("Paciente Fictícia E2E");
      await patient.getByLabel("CPF").fill("52998224725");
      const send = patient.getByRole("button", { name: "Receber código por e-mail" });
      await expect(send).toBeDisabled();
      await patient.getByRole("checkbox", { name: /Li o documento/ }).check();
      // Falta desenhar.
      await expect(send).toBeDisabled();
      await draw(patient, "Quadro da assinatura");
      await patient.getByRole("button", { name: "Limpar" }).click();
      await expect(send).toBeDisabled();
      await draw(patient, "Quadro da assinatura");
      await send.click();
      const code = patient.getByLabel("Código de 6 dígitos");
      await expect(code).toBeVisible({ timeout: 15_000 });

      const right = lastCode();
      await code.fill(right === "000000" ? "111111" : "000000");
      await patient.getByRole("button", { name: "Assinar documento" }).click();
      await expect(patient.getByText("Código inválido ou vencido. Confira ou peça outro.")).toBeVisible();
      await code.fill(right);
      await patient.getByRole("button", { name: "Assinar documento" }).click();
      await expect(patient.getByText(/^Assinado em/)).toBeVisible({ timeout: 20_000 });
      await expect(patient.getByRole("link", { name: "Abrir a versão assinada" })).toBeVisible();
      expect(await patient.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await context.close();
    }

    await page.reload();
    await expect(row.getByText(/Assinado em/)).toBeVisible({ timeout: 15_000 });
    await expect(row.getByRole("button", { name: `Pedir assinatura de ${title}` })).toHaveCount(0);
    const download = page.waitForEvent("download");
    await row.getByRole("button", { name: `Baixar ${title}` }).click();
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  });

  test("só com o teclado, a paciente assina com o nome em letra cursiva", async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    const { url } = await askForSignature(page, `Teclado E2E ${Date.now()}`);

    const context = await browser.newContext({ baseURL, locale: "pt-BR", viewport: { width: 390, height: 844 } });
    try {
      const patient = await context.newPage();
      await patient.goto(url);
      const read = patient.getByRole("link", { name: "Ler o documento" });
      await context.request.get((await read.getAttribute("href")) ?? "");
      await read.click();
      await patient.bringToFront();

      await patient.getByLabel("Nome completo").focus();
      await patient.keyboard.type("Paciente Fictícia E2E");
      await patient.keyboard.press("Tab");
      await patient.keyboard.type("52998224725");
      await patient.keyboard.press("Tab");
      await expect(patient.getByRole("radio", { name: "Desenhar" })).toBeFocused();
      await patient.keyboard.press("ArrowRight");
      await expect(patient.getByRole("radio", { name: "Usar meu nome" })).toBeChecked();
      await patient.keyboard.press("Tab");
      await patient.keyboard.press("Space");
      await expect(patient.getByRole("checkbox", { name: /Li o documento/ })).toBeChecked();
      await patient.keyboard.press("Enter");
      const code = patient.getByLabel("Código de 6 dígitos");
      await expect(code).toBeVisible({ timeout: 15_000 });
      await code.focus();
      await patient.keyboard.type(lastCode());
      await patient.keyboard.press("Enter");
      await expect(patient.getByText(/^Assinado em/)).toBeVisible({ timeout: 20_000 });
    } finally {
      await context.close();
    }
  });

  test("a terapeuta cadastra a assinatura e escolhe incluí-la no documento", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAs(page, "/dashboard/configuracoes?tab=perfil");
    const card = page.getByRole("region", { name: "Assinatura", exact: true });
    await draw(page, "Quadro da sua assinatura");
    await card.getByRole("button", { name: "Salvar assinatura" }).click();
    await expect(card.getByRole("img", { name: "Sua assinatura cadastrada" })).toBeVisible({ timeout: 15_000 });

    try {
      const title = `Assinado pela terapeuta ${Date.now()}`;
      await page.goto("/dashboard/documentos?tab=generated");
      await page.getByRole("button", { name: "Gerar documento" }).click();
      const form = page.getByRole("dialog", { name: "Gerar documento" });
      await form.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
      await form.getByRole("option", { name: new RegExp(flows.patient) }).click();
      await form.getByLabel(/^Template/).selectOption({ label: "Declaração Fictícia E2E" });
      await form.getByLabel("Título do documento").fill(title);
      const include = form.getByRole("checkbox", { name: /Incluir minha assinatura/ });
      await expect(include).not.toBeChecked();
      await include.check();
      const answered = page.waitForResponse((response) => /\/generate\/?$/.test(response.url()) && response.status() === 200);
      await form.getByRole("button", { name: "Gerar PDF" }).click();
      const response = await answered;
      expect(((await response.json()) as { professional_signed_at: string | null }).professional_signed_at).toBeTruthy();
      await expect(page.getByRole("row").filter({ hasText: title })).toBeVisible({ timeout: 15_000 });

      // Rascunho gerado pela lista antes de a assinatura carregar: pergunta em vez de sair em branco.
      const draft = `Rascunho da terapeuta ${Date.now()}`;
      await page.getByRole("button", { name: "Gerar documento" }).click();
      await form.getByRole("combobox", { name: /Paciente/ }).fill("Fictícia");
      await form.getByRole("option", { name: new RegExp(flows.patient) }).click();
      await form.getByLabel(/^Template/).selectOption({ label: "Declaração Fictícia E2E" });
      await form.getByLabel("Título do documento").fill(draft);
      await form.getByRole("button", { name: "Salvar rascunho" }).click();
      await expect(form).toBeHidden({ timeout: 15_000 });

      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(/documents\/my-signature/, async (route) => {
        await held;
        await route.continue();
      });
      await page.reload();
      await page.getByRole("button", { name: `Gerar PDF de ${draft}` }).click({ timeout: 20_000 });
      const ask = page.getByRole("dialog", { name: "Gerar PDF" });
      await expect(ask.getByText("Buscando a sua assinatura…")).toBeVisible();
      await expect(ask.getByRole("button", { name: "Gerar PDF" })).toBeDisabled();
      release();
      await ask.getByRole("checkbox", { name: /Incluir minha assinatura/ }).check({ timeout: 15_000 });
      const generated = page.waitForResponse((item) => /\/generate\/?$/.test(item.url()) && item.status() === 200);
      await ask.getByRole("button", { name: "Gerar PDF" }).click();
      expect(((await (await generated).json()) as { professional_signed_at: string | null }).professional_signed_at).toBeTruthy();
      await expect(ask).toBeHidden({ timeout: 15_000 });
    } finally {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.goto("/dashboard/configuracoes?tab=perfil");
      await card.getByRole("button", { name: "Remover" }).click();
      await page.getByRole("button", { name: "Remover" }).last().click();
      await expect(card.getByRole("img", { name: /em branco/ })).toBeVisible({ timeout: 15_000 });
    }
  });

  test("a paciente recusa com motivo e o terapeuta vê", async ({ page, browser, baseURL }) => {
    test.setTimeout(120_000);
    const { url, row } = await askForSignature(page, `Termo E2E ${Date.now()}`);

    const context = await browser.newContext({ baseURL, locale: "pt-BR" });
    try {
      const patient = await context.newPage();
      await patient.goto(url);
      await patient.getByRole("button", { name: "Não vou assinar" }).click();
      await patient.getByLabel(/Por que você não vai assinar/).fill("Quero conversar antes.");
      await patient.getByRole("button", { name: "Confirmar que não vou assinar" }).click();
      await expect(patient.getByText(/Você recusou este documento/)).toBeVisible({ timeout: 15_000 });
    } finally {
      await context.close();
    }

    await page.reload();
    await expect(row.getByText("Assinatura recusada")).toBeVisible({ timeout: 15_000 });
    await expect(row.getByText("Quero conversar antes.")).toBeVisible();
  });
});
