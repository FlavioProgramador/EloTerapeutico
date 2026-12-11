import { expect, type Page } from "@playwright/test";

/** Credenciais e slug criados por seed-flows.py (dados fictícios). */
export const flows = {
  email: process.env.E2E_FLOWS_EMAIL || "",
  password: process.env.E2E_FLOWS_PASSWORD || "",
  slug: process.env.E2E_FLOWS_SLUG || "clinica-e2e-fluxos",
  patient: "Paciente Fictícia E2E",
};

/** Entra pelo BFF, como o formulário de login faz, e abre o caminho pedido. */
export async function loginAs(page: Page, path: string) {
  expect(flows.email, "rode seed-flows.py antes (E2E_FLOWS_EMAIL)").toBeTruthy();
  await page.goto("/login");
  const status = await page.evaluate(
    async ([email, password]) => {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      return response.status;
    },
    [flows.email, flows.password],
  );
  expect(status).toBe(200);
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** Data local AAAA-MM-DD daqui a `days` dias. */
/** Dias até o próximo dia útil (segunda a sexta): a clínica do seed não atende no fim de semana. */
export function nextWorkdayOffset() {
  let days = 1;
  const date = new Date();
  date.setDate(date.getDate() + days);
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1);
    days += 1;
  }
  return days;
}

export function isoDate(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
