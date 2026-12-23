import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

// Depois das 21h em São Paulo o dia em UTC já é o seguinte.
process.env.TZ = "America/Sao_Paulo";

const { dateTimeInputs } = await import("./src/features/agenda/lib/agenda-rules.ts");
const { defaultCheckoutDueDate } = await import("./src/features/billing/checkout/checkout-formatters.ts");
const { currentMonthRange } = await import("./src/features/financeiro/financeiro-formatters.ts");
const { parseDate, todayISO } = await import("./src/lib/utils.ts");

const LATE = "2026-12-09T00:30:00Z"; // 8 de dezembro, 21h30 em São Paulo

test("remarcar uma sessão à noite abre com o dia e a hora dela", async () => {
  assert.deepEqual(dateTimeInputs(LATE), { date: "2026-12-08", time: "21:30" });

  const tab = await readFile("src/features/records/components/appointments-tab.tsx", "utf8");
  assert.match(tab, /const \{ date, time \} = dateTimeInputs\(appointment\.start_time\);/);
});

test("vencimento e período padrão usam o dia local à noite", (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T01:00:00Z") });
  assert.equal(todayISO(), "2026-12-31");
  assert.equal(defaultCheckoutDueDate(), "2027-01-01");
  assert.deepEqual(currentMonthRange(), { startDate: "2026-12-01", endDate: "2026-12-31" });
});

test("data sem hora aparece no próprio dia", () => {
  assert.equal(parseDate("2026-12-08").toLocaleDateString("pt-BR"), "08/12/2026");
  assert.equal(parseDate(LATE).toLocaleDateString("pt-BR"), "08/12/2026");
});

test("nenhuma tela tira a data de toISOString, que é UTC", async () => {
  // Estes três compensam o fuso antes ou andam em UTC do começo ao fim.
  const allowed = new Set([
    "features/agenda/public/booking-view.ts",
    "features/communications/public/form-question.tsx",
    "features/financeiro/components/financeiro-overview.tsx",
  ]);
  const files = (await readdir("src", { recursive: true })).filter((file) => /\.tsx?$/.test(file));
  const found = [];
  for (const file of files) {
    const name = file.split(path.sep).join("/");
    const source = await readFile(path.join("src", file), "utf8");
    if (/toISOString\(\)\s*\.(?:slice|split|substring)\(/.test(source) && !allowed.has(name)) found.push(name);
  }
  assert.deepEqual(found, []);
});
