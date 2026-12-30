"use client";

import * as React from "react";
import { toast } from "sonner";

import { useAuth } from "@/contexts/auth";
import { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { isValidPhone, maskPhone } from "@/lib/masks";

import { Field, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { ImagePicker } from "../components/image-picker";
import { SignatureCard } from "../components/signature-card";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { useAvatarMutations, useSettingsProfile, useUpdateSettingsProfile } from "../use-settings";

const COUNCILS = [
  ["", "Sem conselho"],
  ["CRP", "CRP · Psicologia"],
  ["CRM", "CRM · Medicina"],
  ["CREFITO", "CREFITO · Fisioterapia e Terapia Ocupacional"],
  ["CRFA", "CRFa · Fonoaudiologia"],
  ["CRN", "CRN · Nutrição"],
  ["CRESS", "CRESS · Serviço Social"],
  ["COREN", "COREN · Enfermagem"],
  ["CREF", "CREF · Educação Física"],
] as const;

type ProfileForm = {
  full_name: string;
  display_name: string;
  phone: string;
  profession: string;
  specialty: string;
  council_type: string;
  crp_number: string;
  therapeutic_approach: string;
  bio: string;
};

export function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

export function avatarUrl(version: string) {
  return `/api/backend/auth/me/avatar/?v=${encodeURIComponent(version)}`;
}

export function ProfileSection() {
  const query = useSettingsProfile();
  const update = useUpdateSettingsProfile();
  const avatar = useAvatarMutations();
  const { updateUser } = useAuth();
  const [errors, setErrors] = React.useState<FieldErrors>({});

  const source = React.useMemo<ProfileForm | undefined>(
    () =>
      query.data && {
        full_name: query.data.full_name,
        display_name: query.data.display_name,
        phone: query.data.phone,
        profession: query.data.profession,
        specialty: query.data.specialty,
        council_type: query.data.council_type,
        crp_number: query.data.crp_number,
        therapeutic_approach: query.data.therapeutic_approach,
        bio: query.data.bio,
      },
    [query.data],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("profile", dirty);

  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data || !form) {
    return <SectionError message="Não foi possível carregar o seu perfil." onRetry={() => void query.refetch()} />;
  }
  const profile = query.data;

  function validate(values: ProfileForm): FieldErrors {
    const next: FieldErrors = {};
    if (values.full_name.trim().length < 3) next.full_name = "Informe o nome completo.";
    if (values.phone && !isValidPhone(values.phone)) next.phone = "Use DDD e número, por exemplo (11) 91234-5678.";
    if (values.council_type && !values.crp_number.trim()) next.crp_number = "Informe o número do registro.";
    if (values.bio.length > 2000) next.bio = "A apresentação pode ter até 2.000 caracteres.";
    return next;
  }

  async function save() {
    if (!form) return;
    const local = validate(form);
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return;
    }
    try {
      const saved = await update.mutateAsync(form);
      updateUser({
        full_name: saved.full_name,
        specialty: saved.specialty,
        phone: saved.phone,
        clinic_name: saved.clinic_name,
      });
      setErrors({});
      toast.success("Perfil salvo.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar o perfil."));
    }
  }

  const bioLength = form.bio.length;
  return (
    <div className="space-y-5">
      <SettingsCard title="Foto" description="Aparece no menu lateral e ajuda a equipe a reconhecer você.">
        <ImagePicker
          src={profile.has_avatar ? avatarUrl(profile.avatar_version) : null}
          alt="Sua foto de perfil"
          fallback={initialsOf(profile.full_name)}
          title="Foto de perfil"
          hint="JPG, PNG ou WebP, até 2 MB. Prefira uma foto quadrada."
          uploading={avatar.upload.isPending}
          removing={avatar.remove.isPending}
          onUpload={(file) => avatar.upload.mutateAsync(file)}
          onRemove={() => avatar.remove.mutateAsync()}
          removeTitle="Remover a foto de perfil?"
        />
      </SettingsCard>

      <SignatureCard />

      <SettingsCard
        title="Dados profissionais"
        description="Usados em documentos, recibos e na identificação do profissional nas mensagens aos pacientes."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome completo" required error={errors.full_name}>
            {(props) => (
              <input {...props} className={fieldControlClass} value={form.full_name} autoComplete="name" maxLength={255} onChange={(e) => set("full_name", e.target.value)} />
            )}
          </Field>
          <Field label="Nome de exibição" optional hint="Como aparece para pacientes, por exemplo “Dra. Ana”." error={errors.display_name}>
            {(props) => (
              <input {...props} className={fieldControlClass} value={form.display_name} maxLength={120} onChange={(e) => set("display_name", e.target.value)} />
            )}
          </Field>
          <Field label="E-mail de acesso" hint="Para trocar o e-mail de login, fale com o suporte.">
            {(props) => <input {...props} className={fieldControlClass} value={profile.email} disabled readOnly />}
          </Field>
          <Field label="Telefone" optional error={errors.phone}>
            {(props) => (
              <input
                {...props}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="(11) 91234-5678"
                className={fieldControlClass}
                value={form.phone}
                onChange={(e) => set("phone", maskPhone(e.target.value))}
              />
            )}
          </Field>
          <Field label="Profissão" optional error={errors.profession}>
            {(props) => (
              <input {...props} className={fieldControlClass} placeholder="Psicóloga" maxLength={100} value={form.profession} onChange={(e) => set("profession", e.target.value)} />
            )}
          </Field>
          <Field label="Especialidade" optional error={errors.specialty}>
            {(props) => (
              <input {...props} className={fieldControlClass} placeholder="Psicologia infantil" maxLength={100} value={form.specialty} onChange={(e) => set("specialty", e.target.value)} />
            )}
          </Field>
          <Field label="Conselho profissional" optional error={errors.council_type}>
            {(props) => (
              <select {...props} className={fieldSelectClass} value={form.council_type} onChange={(e) => set("council_type", e.target.value)}>
                {COUNCILS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                {form.council_type && !COUNCILS.some(([value]) => value === form.council_type) ? (
                  <option value={form.council_type}>{form.council_type}</option>
                ) : null}
              </select>
            )}
          </Field>
          <Field
            label="Número do registro"
            optional={!form.council_type}
            required={Boolean(form.council_type)}
            hint="Como no conselho, por exemplo 06/123456."
            error={errors.crp_number}
          >
            {(props) => (
              <input {...props} className={fieldControlClass} maxLength={24} value={form.crp_number} onChange={(e) => set("crp_number", e.target.value)} />
            )}
          </Field>
          <Field label="Abordagem terapêutica" optional className="sm:col-span-2" error={errors.therapeutic_approach}>
            {(props) => (
              <input
                {...props}
                className={fieldControlClass}
                placeholder="Terapia cognitivo-comportamental, psicanálise, ABA…"
                maxLength={160}
                value={form.therapeutic_approach}
                onChange={(e) => set("therapeutic_approach", e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Apresentação"
            optional
            className="sm:col-span-2"
            hint={`${bioLength}/2000 caracteres`}
            error={errors.bio}
          >
            {(props) => (
              <textarea {...props} rows={5} className={fieldTextareaClass} value={form.bio} onChange={(e) => set("bio", e.target.value)} />
            )}
          </Field>
        </div>
        <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} label="Salvar perfil" />
      </SettingsCard>
    </div>
  );
}
