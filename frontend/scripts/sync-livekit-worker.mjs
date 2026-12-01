#!/usr/bin/env node
// Copia o worker E2EE do livekit-client instalado para public/.
//
// O worker precisa ter exatamente a mesma versão da biblioteca principal: uma
// cópia desatualizada pode quebrar a criptografia ponta a ponta da chamada.
// Uso: `node scripts/sync-livekit-worker.mjs` (copia) ou `--check` (só valida).
import { copyFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const source = new URL(
  "node_modules/livekit-client/dist/livekit-client.e2ee.worker.js",
  root,
);
const target = new URL("public/livekit-client.e2ee.worker.js", root);

async function sameContent() {
  try {
    const [a, b] = await Promise.all([readFile(source), readFile(target)]);
    return a.equals(b);
  } catch {
    return false;
  }
}

if (process.argv.includes("--check")) {
  if (!(await sameContent())) {
    console.error(
      "public/livekit-client.e2ee.worker.js difere do livekit-client instalado. " +
        "Rode `npm run sync:livekit-worker`.",
    );
    process.exit(1);
  }
} else if (!(await sameContent())) {
  await copyFile(fileURLToPath(source), fileURLToPath(target));
  console.log("Worker E2EE do LiveKit sincronizado em public/.");
}
