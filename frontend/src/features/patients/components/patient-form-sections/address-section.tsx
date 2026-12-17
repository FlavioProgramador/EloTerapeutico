"use client";

import { FieldRow, SectionTitle, SelectField, TextField } from "./fields";
import { UF_OPTIONS } from "./options";

export function AddressSection() {
  return (
    <div className="space-y-4">
      <SectionTitle>Endereço</SectionTitle>

      <TextField name="address_zip_code" label="CEP" placeholder="00000-000" mask="cep" className="w-1/2 pr-1.5" />

      <div className="flex gap-3">
        <TextField name="address_street" label="Rua/Avenida" placeholder="Nome da rua" className="flex-[3]" />
        <TextField name="address_number" label="Número" placeholder="123" className="flex-[1]" />
      </div>

      <FieldRow>
        <TextField name="address_complement" label="Complemento" placeholder="Apto, Bloco..." />
        <TextField name="address_neighborhood" label="Bairro" placeholder="Nome do bairro" />
      </FieldRow>

      <FieldRow>
        <TextField name="address_city" label="Cidade" placeholder="Cidade" />
        <SelectField name="address_state" label="Estado" options={UF_OPTIONS} />
      </FieldRow>
    </div>
  );
}
