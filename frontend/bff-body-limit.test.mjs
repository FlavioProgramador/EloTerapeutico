import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  BodyTooLargeError,
  DEFAULT_MAX_BODY_BYTES,
  DEFAULT_MAX_MULTIPART_BYTES,
  maxBodyBytesFor,
  readLimitedBody,
} from "./src/lib/server/request-body.ts";

function streamOf(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

function post(body, headers = {}) {
  return new Request("http://bff.test/api/backend/x", {
    method: "POST",
    body,
    headers,
    duplex: "half",
  });
}

test("limite depende do tipo de conteúdo e aceita configuração", () => {
  assert.equal(maxBodyBytesFor("application/json", {}), DEFAULT_MAX_BODY_BYTES);
  assert.equal(
    maxBodyBytesFor("multipart/form-data; boundary=x", {}),
    DEFAULT_MAX_MULTIPART_BYTES,
  );
  assert.equal(maxBodyBytesFor("application/json", { BFF_MAX_BODY_BYTES: "2048" }), 2048);
  assert.equal(maxBodyBytesFor("application/json", { BFF_MAX_BODY_BYTES: "abc" }), DEFAULT_MAX_BODY_BYTES);
});

test("corpo dentro do limite é repassado sem alteração", async () => {
  const bytes = new TextEncoder().encode('{"ok":true}');
  const body = await readLimitedBody(post(bytes), 1024);
  assert.deepEqual(new Uint8Array(body), bytes);
});

test("content-length acima do limite é rejeitado antes de ler", async () => {
  const request = post("x", { "content-length": "999999" });
  await assert.rejects(readLimitedBody(request, 10), BodyTooLargeError);
});

test("stream sem content-length é cortado ao passar do limite", async () => {
  const chunk = new Uint8Array(8);
  const request = post(streamOf(chunk, chunk, chunk));
  await assert.rejects(readLimitedBody(request, 20), BodyTooLargeError);
});

test("rotas do BFF não bufferizam corpo sem limite", async () => {
  for (const file of [
    "./src/app/api/backend/[...path]/route.ts",
    "./src/app/api/auth/login/route.ts",
    "./src/app/api/auth/register/route.ts",
  ]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /request\.(formData|arrayBuffer|text|json)\(\)/, file);
    assert.match(source, /readRequestBody\(request\)/, file);
  }
});
