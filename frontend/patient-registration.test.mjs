import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  EMPTY_FORM,
  mapServerErrors,
  stepsFor,
  toPayload,
  validateStep,
} from "./src/features/patient-registration/registration-form.ts";

const TODAY = new Date(2026, 10, 26);
const adult = {
  ...EMPTY_FORM,
  full_name: "Paciente Ficticio",
  birth_date: "10/05/1990",
  cpf: "390.533.447-05",
  phone: "(11) 98888-7777",
};

test("menor de idade ganha a etapa do responsável", () => {
  assert.equal(stepsFor(adult, TODAY).includes("responsavel"), false);
  const minor = { ...adult, birth_date: "10/05/2016", cpf: "" };
  assert.equal(stepsFor(minor, TODAY).includes("responsavel"), true);
  assert.deepEqual(validateStep("pessoais", minor, TODAY), {});
  const guardian = validateStep("responsavel", minor, TODAY);
  assert.ok(guardian.guardian_name && guardian.guardian_cpf && guardian.guardian_phone);
});

test("valida CPF, data, telefone, CEP e consentimento", () => {
  const bad = { ...adult, cpf: "111.111.111-11", birth_date: "31/02/1990" };
  const errors = validateStep("pessoais", bad, TODAY);
  assert.ok(errors.cpf);
  assert.ok(errors.birth_date);
  assert.ok(validateStep("pessoais", { ...adult, birth_date: "01/01/2027" }, TODAY).birth_date);
  assert.ok(validateStep("contato", { ...adult, phone: "1234" }, TODAY).phone);
  assert.ok(validateStep("endereco", { ...adult, zip_code: "123" }, TODAY).zip_code);
  assert.ok(validateStep("consentimento", adult, TODAY).consent_accepted);
});

test("payload envia só dígitos, data ISO e WhatsApp igual ao celular", () => {
  const payload = toPayload(adult, "v1", TODAY);
  assert.equal(payload.cpf, "39053344705");
  assert.equal(payload.birth_date, "1990-05-10");
  assert.equal(payload.whatsapp, "11988887777");
  assert.equal(payload.guardian_cpf, "");
});

test("erros do backend voltam para os campos, inclusive endereço", () => {
  const mapped = mapServerErrors({ cpf: ["CPF inválido."], address: { zip_code: ["CEP"] } });
  assert.equal(mapped.cpf, "CPF inválido.");
  assert.equal(mapped.zip_code, "CEP");
});

test("token vem do fragmento, sai da URL e não é persistido", async () => {
  const source = await readFile(
    new URL(
      "./src/features/patient-registration/components/patient-registration-flow.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /window\.location\.hash/);
  assert.match(source, /window\.history\.replaceState/);
  for (const forbidden of ["localStorage", "sessionStorage", "searchParams.get(\"token\")"]) {
    assert.equal(source.includes(forbidden), false, forbidden);
  }
});

test("rotas públicas do cadastro passam só pela verificação de origem", async () => {
  const route = await readFile(
    new URL("./src/app/api/backend/[...path]/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /"patients\/registration\/public\/context"/);
  assert.match(route, /"patients\/registration\/public\/submit"/);
});
