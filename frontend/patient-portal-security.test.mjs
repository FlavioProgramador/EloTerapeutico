import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function read(relativePath) {
  return readFile(new URL(relativePath, import.meta.url), "utf8");
}

test("sessão do portal fica só em cookie httpOnly", async () => {
  const route = await read("./src/app/api/portal/[op]/route.ts");

  assert.match(route, /httpOnly: true/);
  assert.match(route, /sameSite: "lax"/);
  assert.match(route, /isTrustedRequestOrigin\(request\)/);
  // O token de sessão não volta ao navegador no corpo da resposta.
  assert.match(route, /NextResponse\.json\(\{ ok: true \}\)/);
});

test("páginas do portal não guardam nem leem o token no navegador", async () => {
  for (const file of ["portal-home.tsx", "portal-enter.tsx", "portal-login.tsx"]) {
    const source = await read(`./src/features/patient-portal/${file}`);
    assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie/);
  }
});

test("ações do portal só navegam para links do próprio site", async () => {
  const home = await read("./src/features/patient-portal/portal-home.tsx");
  assert.match(home, /startsWith\("\/comunicacoes\/acao\/"\)/);
});

test("link de entrada some da URL e não vaza como referência", async () => {
  const enter = await read("./src/features/patient-portal/portal-enter.tsx");
  const layout = await read("./src/app/portal/layout.tsx");
  assert.match(enter, /router\.replace\("\/portal\/inicio"\)/);
  assert.match(layout, /referrer: "no-referrer"/);
});
