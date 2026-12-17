import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  NON_PAGE_CSP,
  buildPageCsp,
  createNonce,
  liveKitConnectSources,
} from "./src/lib/security/csp.ts";

function directive(policy, name) {
  const found = policy
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  assert.ok(found, `diretiva ${name} ausente`);
  return found.slice(name.length + 1).split(" ");
}

test("scripts das páginas exigem nonce, sem unsafe-inline", () => {
  const policy = buildPageCsp({ nonce: "abc123", isDevelopment: false });
  const scripts = directive(policy, "script-src");

  assert.ok(scripts.includes("'nonce-abc123'"));
  assert.ok(scripts.includes("'strict-dynamic'"));
  assert.ok(!scripts.includes("'unsafe-inline'"));
  assert.ok(!scripts.includes("'unsafe-eval'"));
  assert.deepEqual(directive(policy, "object-src"), ["'none'"]);
  assert.deepEqual(directive(policy, "frame-ancestors"), ["'none'"]);
  assert.deepEqual(directive(policy, "base-uri"), ["'self'"]);
});

test("unsafe-eval só em desenvolvimento", () => {
  const dev = buildPageCsp({ nonce: "n", isDevelopment: true });
  assert.ok(directive(dev, "script-src").includes("'unsafe-eval'"));
});

test("nonce é novo a cada chamada e tem 128 bits", () => {
  const nonces = new Set(Array.from({ length: 50 }, createNonce));
  assert.equal(nonces.size, 50);
  for (const nonce of nonces) {
    assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/);
  }
});

test("connect-src inclui só o LiveKit configurado", () => {
  const policy = buildPageCsp({
    nonce: "n",
    isDevelopment: false,
    liveKitUrl: "wss://elo-abc.livekit.cloud",
  });
  assert.deepEqual(directive(policy, "connect-src"), [
    "'self'",
    "https://elo-abc.livekit.cloud",
    "wss://elo-abc.livekit.cloud",
    "https://*.production.livekit.cloud",
    "wss://*.production.livekit.cloud",
  ]);
  assert.deepEqual(liveKitConnectSources("ws://livekit.example.com"), []);
  assert.deepEqual(liveKitConnectSources("ws://localhost:7880"), [
    "http://localhost:7880",
    "ws://localhost:7880",
  ]);
  assert.deepEqual(liveKitConnectSources("não é url"), []);
});

test("rotas /api têm política fechada", () => {
  assert.deepEqual(directive(NON_PAGE_CSP, "default-src"), ["'none'"]);
  assert.deepEqual(directive(NON_PAGE_CSP, "frame-ancestors"), ["'none'"]);
});

test("proxy e layout entregam o nonce às páginas", async () => {
  const [proxy, layout, config] = await Promise.all([
    readFile(new URL("./src/proxy.ts", import.meta.url), "utf8"),
    readFile(new URL("./src/app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("./next.config.ts", import.meta.url), "utf8"),
  ]);

  // O Next extrai o nonce do CSP da requisição; o layout lê x-nonce.
  assert.match(proxy, /requestHeaders\.set\("Content-Security-Policy", csp\)/);
  assert.match(proxy, /requestHeaders\.set\("x-nonce", nonce\)/);
  assert.match(proxy, /response\.headers\.set\("Content-Security-Policy", csp\)/);
  assert.match(layout, /\.get\("x-nonce"\)/);
  assert.match(layout, /<Providers nonce=\{nonce\}>/);
  // Uma segunda política estática em todas as rotas conflitaria com o nonce.
  assert.doesNotMatch(config, /unsafe-inline/);
});
