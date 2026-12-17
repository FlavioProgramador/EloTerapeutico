"use client";

import { PatientPhotoField } from "../patient-photo-field";
import { FieldRow, SectionTitle, TextField, usePatientForm } from "./fields";

export function PersonalSection({
  preview,
  currentPhoto,
  onPhotoChange,
  onPhotoRemove,
}: {
  preview: string | null;
  currentPhoto: string | null;
  onPhotoChange: React.ComponentProps<typeof PatientPhotoField>["onChange"];
  onPhotoRemove: () => void;
}) {
  const { form, baseId } = usePatientForm();

  return (
    <div className="space-y-4">
      <SectionTitle>Dados Pessoais</SectionTitle>

      <PatientPhotoField
        preview={preview}
        current={currentPhoto}
        error={form.formState.errors.photo?.message?.toString()}
        onChange={onPhotoChange}
        onRemove={onPhotoRemove}
        id={`${baseId}-photo`}
      />

      <TextField name="full_name" label="Nome completo *" placeholder="Nome do paciente" className="w-full" />

      <FieldRow>
        <TextField name="email" label="E-mail" type="email" placeholder="email@exemplo.com" />
        <TextField name="phone" label="Telefone" placeholder="(11) 99999-9999 ou +55 21 99999-9999" mask="phone" />
      </FieldRow>

      <FieldRow>
        <TextField name="birth_date" label="Data de Nascimento *" type="date" />
        <TextField name="treatment_start_date" label="Início dos Atendimentos" type="date" />
      </FieldRow>

      <FieldRow>
        <TextField name="cpf" label="CPF *" placeholder="000.000.000-00" mask="cpf" />
        <TextField name="rg" label="RG" placeholder="00.000.000-0" />
      </FieldRow>

      <FieldRow>
        <TextField name="profession" label="Profissão" placeholder="Profissão" />
        <TextField name="social_network" label="Rede Social" placeholder="@instagram" />
      </FieldRow>
    </div>
  );
}
