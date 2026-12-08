import { expect, test, type Page } from "@playwright/test";

/*
 * Isolamento entre clínicas, de ponta a ponta: navegador → BFF do Next → Django.
 * O cenário vem de seed-multi-tenant.py (dados fictícios).
 */

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} deve ser configurada (rode seed-multi-tenant.py).`);
  return value;
}

async function login(page: Page, email: string) {
  await page.goto("/login");
  const status = await page.evaluate(
    async (credentials) => {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(credentials),
      });
      return response.status;
    },
    { email, password: env("E2E_USER_PASSWORD") },
  );
  expect(status).toBe(200);
}

/** Pedido pela BFF, como a interface faz; o cabeçalho de clínica é opcional. */
async function backend(page: Page, method: string, path: string, organizationId?: string) {
  return page.evaluate(
    async ({ method, path, organizationId }) => {
      const csrf =
        document.cookie
          .split(";")
          .map((part) => part.trim())
          .find((part) => part.startsWith("elo_csrf="))
          ?.slice("elo_csrf=".length) || "";
      const headers: Record<string, string> = { "content-type": "application/json", "x-csrf-token": csrf };
      if (organizationId) headers["x-organization-id"] = organizationId;
      const response = await fetch(`/api/backend/${path}`, {
        method,
        credentials: "include",
        headers,
        body: method === "GET" ? undefined : "{}",
      });
      return { status: response.status, body: await response.text() };
    },
    { method, path, organizationId },
  );
}

test.describe("isolamento entre clínicas", () => {
  test("a dona da clínica A não lê nem altera nada da clínica B", async ({ page }) => {
    await login(page, env("E2E_USER_EMAIL"));
    const patient = env("E2E_PATIENT_B_ID");
    const reads = [
      `patients/${patient}/`,
      `records/patients/${patient}/workspace/`,
      `records/patients/${patient}/anamnesis/`,
      `scheduling/appointments/${env("E2E_APPOINTMENT_B_ID")}/`,
      `finances/${env("E2E_CHARGE_B_ID")}/`,
      `records/evolutions/${env("E2E_EVOLUTION_B_ID")}/`,
    ];
    for (const path of reads) {
      const response = await backend(page, "GET", path);
      expect([403, 404], path).toContain(response.status);
      expect(response.body, path).not.toContain(env("E2E_PATIENT_B_NAME"));
    }

    const writes: Array<[string, string]> = [
      ["PATCH", `patients/${patient}/`],
      ["DELETE", `scheduling/appointments/${env("E2E_APPOINTMENT_B_ID")}/`],
      ["POST", `finances/${env("E2E_CHARGE_B_ID")}/receipt/`],
      ["POST", `patients/${patient}/export-data/`],
    ];
    for (const [method, path] of writes) {
      const response = await backend(page, method, path);
      expect([403, 404], `${method} ${path}`).toContain(response.status);
    }

    const search = await backend(page, "GET", `patients/?search=${encodeURIComponent("Sigiloso")}`);
    expect(search.status).toBe(200);
    expect(search.body).not.toContain(env("E2E_PATIENT_B_NAME"));
  });

  test("escolher a clínica B no cabeçalho não abre a clínica de outra pessoa", async ({ page }) => {
    await login(page, env("E2E_USER_EMAIL"));
    const response = await backend(page, "GET", "patients/", env("E2E_CLINIC_B_ID"));
    expect([401, 403, 404]).toContain(response.status);
    expect(response.body).not.toContain(env("E2E_PATIENT_B_NAME"));
  });

  test("a lista de pacientes na tela mostra só a própria clínica", async ({ page }) => {
    await login(page, env("E2E_USER_EMAIL"));
    await page.goto("/dashboard/patients");
    await expect(page.getByText("Paciente E2E Clínica A").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(env("E2E_PATIENT_B_NAME"))).toHaveCount(0);
  });

  test("a recepção vê o cadastro, mas não o prontuário da própria clínica", async ({ page }) => {
    await login(page, env("E2E_RECEPTION_EMAIL"));
    const patient = env("E2E_PATIENT_A_ID");
    expect((await backend(page, "GET", `patients/${patient}/`)).status).toBe(200);
    const record = await backend(page, "GET", `records/patients/${patient}/workspace/`);
    expect([403, 404]).toContain(record.status);
    expect(record.body).not.toContain("Evolução fictícia da clínica A.");
  });

  test("a dona da clínica B também não vê a clínica A", async ({ page }) => {
    await login(page, env("E2E_OTHER_OWNER_EMAIL"));
    const response = await backend(page, "GET", `patients/${env("E2E_PATIENT_A_ID")}/`);
    expect([403, 404]).toContain(response.status);
    expect((await backend(page, "GET", "patients/", env("E2E_CLINIC_A_ID"))).status).not.toBe(200);
  });
});
