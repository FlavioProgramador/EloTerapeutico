import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { QueryClient } from "@tanstack/react-query";

import { createSessionCache } from "./src/lib/session-cache.ts";

const KEY = ["assistant", "briefing"];
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

test("sair apaga do navegador os dados de quem estava conectado", () => {
  const client = newClient();
  const session = createSessionCache(client);
  session.enter(1);
  client.setQueryData(KEY, { today: [{ patient: "Paciente Fictícia" }] });
  client.setQueryData(["patients"], [{ name: "Paciente Fictícia" }]);
  session.leave();
  assert.equal(client.getQueryData(KEY), undefined);
  assert.equal(client.getQueryCache().getAll().length, 0);
});

test("outra conta não vê o cache da anterior; a mesma pessoa mantém o dela", () => {
  const client = newClient();
  const session = createSessionCache(client);
  session.enter(1);
  client.setQueryData(KEY, { de: 1 });
  session.enter(1);
  assert.deepEqual(client.getQueryData(KEY), { de: 1 });
  session.enter(2);
  assert.equal(client.getQueryData(KEY), undefined);
});

test("resposta que chega depois da saída não volta para o cache", async () => {
  const client = newClient();
  const session = createSessionCache(client);
  session.enter(1);
  let answer;
  const pending = client.fetchQuery({ queryKey: KEY, queryFn: () => new Promise((resolve) => (answer = resolve)) }).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve));
  session.leave();
  answer({ today: [{ patient: "Paciente Fictícia" }] });
  await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, 20))]);
  assert.equal(client.getQueryData(KEY), undefined);
});

test("toda troca de pessoa na autenticação passa por essa regra", async () => {
  const auth = await readFile("./src/contexts/auth.tsx", "utf8");
  // Só os dois pontos que cuidam do cache mexem direto no usuário (além de editar o próprio perfil).
  assert.equal(auth.match(/setUser\(null\)/g).length, 1);
  assert.match(auth, /sessionCache\.leave\(\);\s+setUser\(null\)/);
  assert.match(auth, /sessionCache\.enter\(response\.data\.id\);\s+setUser\(response\.data\)/);
});
