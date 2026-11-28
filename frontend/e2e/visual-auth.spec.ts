import { expect, test } from "@playwright/test";

const TECHNICAL_CONTENT =
  /(?:EMAIL_BACKEND|DEFAULT_FROM_EMAIL|Traceback|Internal Server Error|Connection refused|ECONNREFUSED)/i;

// Tokens do tema atual (orange-theme.css): laranja escurecido para texto e
// menu lateral claro, um tom abaixo do papel.
const PRIMARY_TOKENS = ["21 75% 40%"];
const SIDEBAR_TOKENS = ["50 15% 92%"];

test("login usa a moldura de acesso e a identidade laranja", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  // O Elo abre no escuro por padrão (defaultTheme="dark"); aqui o usuário escolheu o claro.
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"));
  await page.goto("/login");

  await expect(page.getByRole("heading", { level: 1 })).toContainText("de volta");
  await expect(page.getByRole("complementary", { name: "Como é o Elo por dentro" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(TECHNICAL_CONTENT);

  const theme = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      primary: styles.getPropertyValue("--primary").trim(),
      sidebar: styles.getPropertyValue("--sidebar").trim(),
    };
  });

  expect(PRIMARY_TOKENS).toContain(theme.primary);
  expect(SIDEBAR_TOKENS).toContain(theme.sidebar);
  expect(theme.primary).not.toMatch(/(?:142|149|159|177)\s/);
});

test("cadastro mostra as etapas e o resumo do plano escolhido", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/register");

  await expect(page.getByRole("list", { name: "Etapas do cadastro" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(TECHNICAL_CONTENT);

  await page.goto("/register?plan=essencial");
  await expect(page.getByText("Plano escolhido")).toBeVisible();
});

test("autenticação continua responsiva sem rolagem horizontal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });

  for (const path of ["/login", "/register"]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  }
});
