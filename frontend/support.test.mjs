import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { groupByDay, hasPersonalData, resolveTab, searchArticles, whatsAppLink } from "./src/features/support/support-rules.ts";

const article = (slug, extra = {}) => ({ slug, category: "agenda", title: slug, keywords: [], text: "", steps: [], href: "", frequent: false, ...extra });

test("busca sem acento, com todas as palavras e título na frente", () => {
  const rows = [
    article("texto", { title: "Outro", text: "Fale da sessão aqui e da falta" }),
    article("titulo", { title: "Marcar uma sessão", text: "registrar falta" }),
    article("chave", { title: "Horário", keywords: ["sessao", "falta"] }),
  ];
  assert.deepEqual(searchArticles(rows, "como faço SESSAO com falta?").map((row) => row.slug), ["titulo", "chave", "texto"]);
  assert.deepEqual(searchArticles(rows, "sessão inexistente"), []);
  assert.deepEqual(searchArticles(rows, "como de a"), []);
  assert.deepEqual(searchArticles(rows, "   "), []);
});

test("novidades agrupam por dia sem mudar a ordem", () => {
  const item = (slug, published_on) => ({ slug, published_on });
  const groups = groupByDay([item("a", "2026-11-30"), item("b", "2026-11-30"), item("c", "2026-11-01")]);
  assert.deepEqual(groups.map((group) => group.items.map((row) => row.slug)), [["a", "b"], ["c"]]);
});

test("dado pessoal é avisado antes do envio", () => {
  for (const text of ["cpf 529.982.247-25", "52998224725", "(11) 91234-5678", "11 3456-7890", "a@b.com.br"]) {
    assert.equal(hasPersonalData(text), true, text);
  }
  for (const text of ["50 minutos em 2026", "R$ 1.234,56", "das 08:00 às 18:30"]) assert.equal(hasPersonalData(text), false, text);
});

test("aba e WhatsApp inválidos caem no padrão seguro", () => {
  assert.equal(resolveTab("x"), "ajuda");
  assert.equal(resolveTab("ideias"), "ideias");
  assert.equal(whatsAppLink("+55 11 91234-5678"), "https://wa.me/5511912345678");
  assert.equal(whatsAppLink(""), null);
  assert.equal(whatsAppLink("javascript:1"), null);
});

test("todo artigo aponta para uma tela que existe", () => {
  const content = readFileSync(new URL("../backend/apps/support/content.py", import.meta.url), "utf8");
  const settings = readFileSync(new URL("./src/features/settings/settings-page.tsx", import.meta.url), "utf8");
  const hrefs = [...content.matchAll(/"(\/(?:dashboard|suporte)[^"]*)"/g)].map((match) => match[1]);
  assert.ok(hrefs.length > 25);
  for (const href of hrefs) {
    const url = new URL(href, "http://elo.test");
    assert.ok(existsSync(new URL(`./src/app${url.pathname}/page.tsx`, import.meta.url)), href);
    const tab = url.searchParams.get("tab");
    if (tab) assert.ok(settings.includes(`{ id: "${tab}"`), href);
  }
});

test("o suporte é uma página própria, protegida e fora do menu", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.ok(!existsSync(new URL("./src/app/dashboard/suporte", import.meta.url)));
  assert.match(read("./src/proxy.ts"), /isSupportRoute/);
  assert.doesNotMatch(read("./src/components/navigation/sidebar.tsx"), /name: "Suporte"/);
  assert.match(read("./src/components/navigation/header.tsx"), /href="\/suporte"\s+target="_blank"/);
});

test("os exemplos da caixa de busca têm resposta", () => {
  const content = readFileSync(new URL("../backend/apps/support/content.py", import.meta.url), "utf8");
  const help = readFileSync(new URL("./src/features/support/help-tab.tsx", import.meta.url), "utf8");
  const examples = help.match(/Ex\.: ([^"]+)"/)[1].split(", ");
  const titles = [...content.matchAll(/Article\(\s+"([^"]+)",\s+"[^"]+",\s+"([^"]+)"/g)].map(([, slug, title]) => article(slug, { title }));
  for (const example of examples) assert.ok(searchArticles(titles, example).length, example);
});
