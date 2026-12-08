import test from "node:test";
import assert from "node:assert/strict";

import {
  hasYearlyOption,
  orderPlans,
  storageLabel,
  unlocks,
  visibleGroups,
} from "./src/features/landing/pricing/pricing-data.ts";

const price = (slug, amount, interval = "MONTHLY") => ({
  id: slug.length,
  slug,
  available: true,
  total_amount: amount,
  billing_interval: interval,
  billing_model: "RECURRING",
  currency: "BRL",
});

const features = (extra = {}) => ({
  agenda: true,
  patients: true,
  clinical_records: true,
  financial: false,
  documents: true,
  forms: false,
  reports: false,
  ai: false,
  telemedicine: false,
  ...extra,
});

const comms = (extra = {}) => ({ enabled: true, emails_per_month: 200, custom_templates: 0, automations: 0, whatsapp: false, ...extra });

const plans = [
  {
    id: 3, name: "Premium", slug: "premium", max_patients: null, max_storage_mb: null,
    features: features({ financial: true, forms: true, reports: true, telemedicine: true, ai: true }),
    communications: comms({ emails_per_month: 1000, custom_templates: 50, automations: 20 }),
    prices: [price("premium-m", "149.90")],
  },
  {
    id: 1, name: "Essencial", slug: "essencial", max_patients: 20, max_storage_mb: 512,
    features: features(), communications: comms(), prices: [price("ess-m", "49.90")],
  },
  {
    id: 2, name: "Profissional", slug: "profissional", max_patients: null, max_storage_mb: 2048,
    features: features({ financial: true, forms: true, reports: true, telemedicine: true }),
    communications: comms({ emails_per_month: 1000, custom_templates: 50, automations: 20 }),
    prices: [price("pro-m", "89.90")],
  },
];

test("planos em ordem de preço", () => {
  assert.deepEqual(orderPlans(plans).map((plan) => plan.slug), ["essencial", "profissional", "premium"]);
});

test("plano sem preço disponível sai da página", () => {
  const semPreco = { ...plans[0], slug: "sem-preco", prices: [] };
  assert.equal(orderPlans([...plans, semPreco]).length, 3);
});

test("cada plano mostra só o que acrescenta ao anterior", () => {
  const result = unlocks(orderPlans(plans));
  assert.equal(result[0].base, null);
  assert.ok(result[0].items.includes("Pacientes: até 20"));
  assert.ok(result[0].items.includes("512 MB de armazenamento"));
  assert.equal(result[1].base, "Essencial");
  assert.ok(result[1].items.includes("Financeiro"));
  assert.ok(result[1].items.includes("Pacientes ilimitados"));
  assert.ok(!result[1].items.includes("Agenda"));
  assert.deepEqual(result[2].items, ["Lia", "Armazenamento sem limite"]);
});

test("WhatsApp desligado em todos não vira linha", () => {
  const keys = visibleGroups(orderPlans(plans)).flatMap((group) => group.rows.map((row) => row.key));
  assert.ok(!keys.includes("whatsapp"));
  assert.ok(keys.includes("telemedicine"));
});

test("sem limites de comunicação na API, o grupo some", () => {
  const semComms = plans.map((plan) => ({ ...plan, communications: undefined }));
  const names = visibleGroups(orderPlans(semComms)).map((group) => group.name);
  assert.ok(!names.includes("Comunicação"));
});

test("chave anual só quando todos têm preço anual", () => {
  assert.equal(hasYearlyOption(plans), false);
  const comAnual = plans.map((plan) => ({ ...plan, prices: [...plan.prices, price(`${plan.slug}-a`, "999.00", "YEARLY")] }));
  assert.equal(hasYearlyOption(comAnual), true);
});

test("armazenamento em MB ou GB", () => {
  assert.equal(storageLabel(512), "512 MB");
  assert.equal(storageLabel(2048), "2 GB");
  assert.equal(storageLabel(1536), "1,5 GB");
});
