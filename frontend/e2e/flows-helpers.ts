import { expect, type Page } from "@playwright/test";

/** Credenciais e slug criados por seed-flows.py (dados fictícios). */
export const flows = {
  email: process.env.E2E_FLOWS_EMAIL || "",
  password: process.env.E2E_FLOWS_PASSWORD || "",
  slug: process.env.E2E_FLOWS_SLUG || "clinica-e2e-fluxos",
  patient: "Paciente Fictícia E2E",
};

/** Outras pessoas do seed, todas com a mesma senha da execução. */
export const ROLE_EMAILS = {
  receptionist: "recepcao-fluxos-e2e@example.test",
};

/** Entra pelo BFF, como o formulário de login faz, e abre o caminho pedido. */
export async function loginAs(page: Page, path: string, asEmail = flows.email) {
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
    [asEmail, flows.password],
  );
  expect(status).toBe(200);
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/**
 * Hoje no fuso da clínica, como meia-noite UTC para somar dias sem surpresa.
 * O runner do CI roda em UTC: à noite, lá já é o dia seguinte, e a agenda ainda está no de hoje.
 */
function clinicToday() {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return new Date(`${day}T00:00:00Z`);
}

/** Dias até o próximo dia útil (segunda a sexta): a clínica do seed não atende no fim de semana. */
export function nextWorkdayOffset() {
  const date = clinicToday();
  let days = 0;
  do {
    date.setUTCDate(date.getUTCDate() + 1);
    days += 1;
  } while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
  return days;
}

/** Data AAAA-MM-DD daqui a `days` dias, no fuso da clínica. */
export function isoDate(days: number) {
  const date = clinicToday();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
