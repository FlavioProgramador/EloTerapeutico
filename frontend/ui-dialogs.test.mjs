import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const src = new URL("./src/", import.meta.url);

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) return sourceFiles(url);
      return /\.(tsx?|jsx?)$/.test(entry.name) ? [url] : [];
    }),
  );
  return files.flat();
}

test("o app não usa diálogos nativos do navegador", async () => {
  // confirm/alert/prompt do navegador mostram "localhost diz" e botões OK/Cancelar
  // genéricos. Use useConfirm/usePrompt (components/ui/confirm-dialog) ou toast.
  const native = /\bwindow\.(confirm|alert|prompt)\s*\(|(^|[^.\w])(alert|prompt)\s*\(\s*["'`]|(^|[^.\w])confirm\s*\(\s*["'`]/m;
  const offenders = [];
  for (const file of await sourceFiles(src)) {
    const text = await readFile(file, "utf8");
    if (native.test(text)) offenders.push(file.pathname.split("/src/")[1]);
  }
  assert.deepEqual(offenders, []);
});
