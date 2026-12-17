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

// A confirmação abre de dentro de gavetas e modais (descartar alterações,
// arquivar): se ficar numa camada abaixo deles, aparece escondida e o botão
// não responde. Só os avisos (toasts) podem ficar acima dela.
test("a confirmação fica acima de toda gaveta e modal fixos", async () => {
  const layer = (classes) => {
    const match = classes.match(/(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?=\s|$)/);
    return match ? Number(match[1] ?? match[2]) : null;
  };
  const confirmSource = await readFile(new URL("components/ui/confirm-dialog.tsx", src), "utf8");
  const confirmLayer = layer(confirmSource.match(/className="(fixed inset-0 [^"]*)"/)[1]);
  const toastSource = await readFile(new URL("contexts/toast.tsx", src), "utf8");
  const toastLayer = layer(toastSource.match(/className="(fixed [^"]*)"/)[1]);

  const above = [];
  for (const file of await sourceFiles(src)) {
    const name = file.pathname.split("/src/")[1];
    if (name === "components/ui/confirm-dialog.tsx" || name === "contexts/toast.tsx") continue;
    const text = await readFile(file, "utf8");
    // Classes de elementos fixos e também de containers relativos de painel (z-[120] no editor de modelos).
    for (const [, classes] of text.matchAll(/"([^"]*\b(?:fixed|relative)\b[^"]*)"/g)) {
      const value = layer(classes);
      if (value !== null && value >= confirmLayer) above.push(`${name}: z-${value}`);
    }
  }

  assert.deepEqual(above, []);
  assert.ok(confirmLayer < toastLayer, "os avisos continuam acima da confirmação");
});
