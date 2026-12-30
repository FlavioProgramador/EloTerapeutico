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
