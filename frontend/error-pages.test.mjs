import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

import { exitFor } from "./src/components/page-fallback/exits.ts";
import { resolveStoredTheme } from "./src/components/page-fallback/stored-theme.ts";

const app = new URL("./src/app/", import.meta.url);
const shared = new URL("./src/components/page-fallback/", import.meta.url);

const ERROR_SCREENS = ["error.tsx", "global-error.tsx", "dashboard/error.tsx", "portal/error.tsx"];
const NOT_FOUND_SCREENS = ["not-found.tsx", "dashboard/not-found.tsx"];

const read = (path, base = app) => readFile(new URL(path, base), "utf8");

test("a saída oferecida nunca é a própria página que falhou", () => {
  assert.equal(exitFor("site", "/planos").href, "/");
  assert.equal(exitFor("site", "/").href, "/login");

  assert.equal(exitFor("dashboard", "/dashboard/agenda").href, "/dashboard");
  assert.equal(exitFor("dashboard", "/dashboard").href, "/suporte");
  // Relatórios divide o caminho com a Visão geral; só a busca muda.
  assert.equal(exitFor("dashboard", "/dashboard?view=reports").href, "/dashboard");

  assert.equal(exitFor("portal", "/portal/inicio").href, "/portal");
  assert.equal(exitFor("portal", "/portal").href, "/");
});

test("toda saída leva a uma página que existe", async () => {
  const targets = ["/", "/login", "/dashboard", "/suporte", "/portal"];
  for (const area of ["site", "dashboard", "portal"]) {
    for (const path of ["/", "/dashboard", "/portal", "/outra"]) {
      const { href, label } = exitFor(area, path);
      assert.ok(targets.includes(href), href);
      assert.ok(label.length > 0);
      await access(new URL(`.${href === "/" ? "" : href}/page.tsx`, app));
    }
  }
});

test("a tela global segue o tema salvo e usa o escuro como padrão", () => {
  assert.equal(resolveStoredTheme("light", true), "light");
  assert.equal(resolveStoredTheme("dark", false), "dark");
  assert.equal(resolveStoredTheme("system", true), "dark");
  assert.equal(resolveStoredTheme("system", false), "light");
  // Mesmo padrão do ThemeProvider: sem escolha salva, escuro.
  assert.equal(resolveStoredTheme(null, false), "dark");
  assert.equal(resolveStoredTheme("qualquer-coisa", false), "dark");
});

test("telas de erro são client components e não recebem o erro", async () => {
  const sources = await Promise.all(ERROR_SCREENS.map((path) => read(path)));
  const fallback = await read("error-fallback.tsx", shared);

  for (const [index, source] of sources.entries()) {
    assert.match(source, /^"use client";/, ERROR_SCREENS[index]);
  }
  // O Next entrega `error` como prop. Sem ler a prop, a mensagem interna não tem
  // como chegar à tela nem ao console.
  for (const source of [...sources, fallback]) {
    assert.doesNotMatch(source, /\berror\s*[,}:.]|\.(message|stack|digest|cause)\b|console\./);
  }
});

test("nenhuma tela usa script inline, bloqueado pela CSP", async () => {
  const sources = await Promise.all([
    ...ERROR_SCREENS.map((path) => read(path)),
    ...NOT_FOUND_SCREENS.map((path) => read(path)),
    ...["page-message.tsx", "error-fallback.tsx"].map((path) => read(path, shared)),
  ]);
  for (const source of sources) {
    assert.doesNotMatch(source, /<script|next\/script|dangerouslySetInnerHTML/i);
  }
});

test("a tela global traz documento, idioma e estilos próprios", async () => {
  const source = await read("global-error.tsx");
  // Ela substitui o layout raiz, então nada do que ele carrega está presente.
  assert.match(source, /<html[^>]*lang="pt-BR"/);
  assert.match(source, /<body/);
  for (const sheet of ["globals.css", "orange-theme.css", "legacy-typography.css"]) {
    assert.ok(source.includes(`import "./${sheet}"`), sheet);
  }
  // Fora do roteador, retry() não busca a página de novo.
  assert.match(source, /window\.location\.reload\(\)/);
});
