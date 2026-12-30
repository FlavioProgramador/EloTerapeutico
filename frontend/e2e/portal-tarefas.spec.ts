import { expect, test } from "@playwright/test";

import { loginAs } from "./flows-helpers";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

test("terapeuta envia uma tarefa, o paciente responde no portal e a resposta volta ao prontuário", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const patientName = `Portal Fictício ${info.retry}`;
  const title = `Tarefa E2E ${Date.now()}`;

  await loginAs(page, "/dashboard/patients");
  await page.getByRole("searchbox", { name: "Buscar pacientes", exact: true }).fill(patientName);
  await page.getByRole("button", { name: `Abrir ações de ${patientName}` }).click();
  await page.getByRole("menuitem", { name: /prontuário/i }).click();
  await page.getByRole("tab", { name: "Tarefas" }).click();
  const form = page.getByRole("form", { name: "Nova tarefa" });
  await form.getByLabel("Título").fill(title);
  await form.getByLabel(/^Orientação/).fill("Anote um momento fictício por dia.");
  await form.getByRole("button", { name: "Enviar ao paciente" }).click();
  const card = page.getByRole("article", { name: title });
  await expect(card.getByText("Aguardando o paciente")).toBeVisible({ timeout: 15_000 });

  const context = await browser.newContext({ baseURL, locale: "pt-BR", viewport: { width: 390, height: 844 } });
  try {
    const portal = await context.newPage();
    const token = `${process.env.E2E_FLOWS_PASSWORD}-tarefas-${info.retry}`;
    await portal.goto(`/portal/entrar?token=${encodeURIComponent(token)}`);
    const task = portal.getByRole("region", { name: "Tarefas" }).getByRole("listitem").filter({ hasText: title });
    await expect(task.getByText("Anote um momento fictício por dia.")).toBeVisible({ timeout: 20_000 });
    await task.getByLabel(/^Comentário/).fill("Consegui quatro dias.");
    await task.getByRole("button", { name: "Marcar como feita" }).click();
    await expect(task.getByText("Feita", { exact: true })).toBeVisible({ timeout: 15_000 });

    await portal.reload();
    await expect(task.getByLabel(/^Comentário/)).toHaveValue("Consegui quatro dias.", { timeout: 15_000 });
    expect(await portal.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await context.close();
  }

  await page.reload();
  await expect(card.getByText(/^Feita em/)).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText("Consegui quatro dias.")).toBeVisible();
});
