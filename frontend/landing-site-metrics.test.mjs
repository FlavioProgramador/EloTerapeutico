import test from "node:test";
import assert from "node:assert/strict";

import { buildPayload, eventForHref, optedOut } from "./src/features/landing/site-metrics.ts";

const site = { pathname: "/precos", search: "", origin: "https://elo.example.test" };

test("links de cadastro viram teste ou assinatura", () => {
  assert.equal(eventForHref("/register?plan=premium&mode=trial", site.origin), "cta_trial");
  assert.equal(eventForHref("/register", site.origin), "cta_trial");
  assert.equal(eventForHref("/register?plan=premium&mode=paid", site.origin), "cta_checkout");
  assert.equal(eventForHref("/login", site.origin), null);
  assert.equal(eventForHref("https://outro.example.test/register", site.origin), null);
  assert.equal(eventForHref(null, site.origin), null);
});

test("da origem externa vai só o domínio", () => {
  const payload = buildPayload("view", site, "https://www.google.com/search?q=terapia+consultorio", 390.4);
  assert.deepEqual(payload, { event: "view", path: "/precos", width: 390, referrer: "https://www.google.com/" });
});

test("navegação dentro do site e campanha", () => {
  const internal = buildPayload("view", site, "https://elo.example.test/modulos", 1440);
  assert.equal(internal.internal, true);
  assert.equal(internal.referrer, undefined);
  const campaign = buildPayload("view", { ...site, search: "?utm_source=instagram&x=1" }, "", 1440);
  assert.equal(campaign.utm_source, "instagram");
});

test("quem pediu para não ser acompanhado fica de fora", () => {
  assert.equal(optedOut({ globalPrivacyControl: true }), true);
  assert.equal(optedOut({ doNotTrack: "1" }), true);
  assert.equal(optedOut({ doNotTrack: "0" }), false);
});
