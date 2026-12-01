"use client";

import { Info } from "lucide-react";
import type { InputHTMLAttributes, ReactNode } from "react";

import { maskCep, maskCpf, maskPhone } from "@/lib/masks";

import {
  type FieldErrors,
  type FieldName,
  type RegistrationForm,
  type StepId,
  UF_OPTIONS,
  isMinor,
  maskDate,
} from "../registration-form";

type Change = <K extends FieldName>(field: K, value: RegistrationForm[K]) => void;

interface StepProps {
  form: RegistrationForm;
  errors: FieldErrors;
  onChange: Change;
}

const MASKS: Partial<Record<FieldName, (value: string) => string>> = {
  cpf: maskCpf,
  guardian_cpf: maskCpf,
  phone: maskPhone,
  whatsapp: maskPhone,
  guardian_phone: maskPhone,
  emergency_contact_phone: maskPhone,
  zip_code: maskCep,
  birth_date: maskDate,
};

function TextField({
  name,
  label,
  form,
  errors,
  onChange,
  optional,
  hint,
  className,
  ...input
}: StepProps & {
  name: FieldName;
  label: string;
  optional?: boolean;
  hint?: string;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "value" | "onChange" | "form">) {
  const id = `reg-${name}`;
  const error = errors[name];
  const mask = MASKS[name];
  return (
    <div className={`lp-reg-field ${className ?? ""}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="lp-reg-opt">opcional</span>}
      </label>
      <input
        id={id}
        name={name}
        className="lp-reg-input"
        value={String(form[name] ?? "")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={(event) =>
          onChange(name, (mask ? mask(event.target.value) : event.target.value) as never)
        }
        {...input}
      />
      {error ? (
        <span id={`${id}-error`} className="lp-reg-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <small id={`${id}-hint`}>{hint}</small>
      ) : null}
    </div>
  );
}

function SelectField({
  name,
  label,
  options,
  form,
  errors,
  onChange,
  optional,
  className,
}: StepProps & {
  name: FieldName;
  label: string;
  options: { value: string; label: string }[];
  optional?: boolean;
  className?: string;
}) {
  const id = `reg-${name}`;
  const error = errors[name];
  return (
    <div className={`lp-reg-field ${className ?? ""}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="lp-reg-opt">opcional</span>}
      </label>
      <select
        id={id}
        name={name}
        className="lp-reg-input"
        value={String(form[name] ?? "")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(name, event.target.value as never)}
      >
        <option value="">Selecione</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <span id={`${id}-error`} className="lp-reg-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

function Chips({
  name,
  legend,
  options,
  form,
  onChange,
}: StepProps & {
  name: FieldName;
  legend: string;
  options: { value: string; label: string }[];
}) {
  return (
    <fieldset className="lp-reg-chips">
      <legend className="lp-reg-legend">
        {legend}
        <span className="lp-reg-opt">opcional</span>
      </legend>
      {options.map((option) => (
        <label key={option.value} className="lp-reg-chip">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={form[name] === option.value}
            onChange={() => onChange(name, option.value as never)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="lp-reg-note">
      <Info aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

const GENDERS = [
  { value: "F", label: "Feminino" },
  { value: "M", label: "Masculino" },
  { value: "O", label: "Outro" },
  { value: "N", label: "Prefiro não informar" },
];

const MARITAL = [
  { value: "single", label: "Solteiro(a)" },
  { value: "married", label: "Casado(a)" },
  { value: "divorced", label: "Divorciado(a)" },
  { value: "widowed", label: "Viúvo(a)" },
  { value: "other", label: "Outro" },
];

function PersonalStep(props: StepProps) {
  const minor = isMinor(props.form);
  return (
    <div className="lp-reg-grid">
      <TextField {...props} name="full_name" label="Nome completo" autoComplete="name" />
      <TextField
        {...props}
        name="social_name"
        label="Nome social"
        optional
        hint="Como você prefere ser chamado(a), se for diferente."
        autoComplete="nickname"
      />
      <TextField
        {...props}
        className="is-half keep"
        name="birth_date"
        label="Nascimento"
        placeholder="DD/MM/AAAA"
        inputMode="numeric"
        autoComplete="bday"
      />
      <TextField
        {...props}
        className="is-half keep"
        name="cpf"
        label="CPF"
        optional={minor}
        placeholder="000.000.000-00"
        inputMode="numeric"
      />
      <TextField {...props} className="is-half" name="rg" label="RG" optional />
      <SelectField
        {...props}
        className="is-half"
        name="marital_status"
        label="Estado civil"
        options={MARITAL}
        optional
      />
      <TextField
        {...props}
        name="profession"
        label="Profissão"
        optional
        autoComplete="organization-title"
      />
      <Chips {...props} name="gender" legend="Gênero" options={GENDERS} />
      {minor && (
        <Note>
          Como o paciente é menor de idade, vamos pedir os dados do responsável
          legal mais adiante. O CPF do paciente é opcional.
        </Note>
      )}
    </div>
  );
}

function ContactStep(props: StepProps) {
  const { form, onChange } = props;
  return (
    <div className="lp-reg-grid">
      <TextField
        {...props}
        name="phone"
        label="Celular"
        placeholder="(11) 91234-5678"
        inputMode="tel"
        autoComplete="tel-national"
      />
      <label className="lp-reg-check">
        <input
          type="checkbox"
          checked={form.whatsapp_same}
          onChange={(event) => onChange("whatsapp_same", event.target.checked)}
        />
        <span>Este número também é meu WhatsApp</span>
      </label>
      {!form.whatsapp_same && (
        <TextField
          {...props}
          name="whatsapp"
          label="WhatsApp"
          optional
          placeholder="(11) 91234-5678"
          inputMode="tel"
        />
      )}
      <TextField
        {...props}
        name="email"
        label="E-mail"
        optional
        type="email"
        placeholder="voce@exemplo.com"
        inputMode="email"
        autoComplete="email"
      />
    </div>
  );
}

function AddressStep(props: StepProps) {
  return (
    <div className="lp-reg-grid">
      <TextField
        {...props}
        className="is-half keep"
        name="zip_code"
        label="CEP"
        placeholder="00000-000"
        inputMode="numeric"
        autoComplete="postal-code"
      />
      <SelectField
        {...props}
        className="is-half keep"
        name="state"
        label="UF"
        options={UF_OPTIONS.map((uf) => ({ value: uf, label: uf }))}
      />
      <TextField
        {...props}
        name="street"
        label="Rua"
        autoComplete="address-line1"
      />
      <TextField
        {...props}
        className="is-third keep"
        name="number"
        label="Número"
        inputMode="text"
      />
      <TextField
        {...props}
        className="is-two-thirds"
        name="complement"
        label="Complemento"
        optional
        autoComplete="address-line2"
      />
      <TextField
        {...props}
        className="is-half"
        name="neighborhood"
        label="Bairro"
      />
      <TextField
        {...props}
        className="is-half"
        name="city"
        label="Cidade"
        autoComplete="address-level2"
      />
    </div>
  );
}

function GuardianStep(props: StepProps) {
  return (
    <div className="lp-reg-grid">
      <Note>
        Quem é o responsável legal pelo paciente? Ele assina o consentimento e é
        quem o consultório procura para assuntos do atendimento.
      </Note>
      <TextField {...props} name="guardian_name" label="Nome do responsável" />
      <TextField
        {...props}
        className="is-half"
        name="guardian_relationship"
        label="Parentesco"
        placeholder="Mãe, pai, avó…"
      />
      <TextField
        {...props}
        className="is-half"
        name="guardian_cpf"
        label="CPF do responsável"
        placeholder="000.000.000-00"
        inputMode="numeric"
      />
      <TextField
        {...props}
        className="is-half"
        name="guardian_phone"
        label="Telefone"
        placeholder="(11) 91234-5678"
        inputMode="tel"
      />
      <TextField
        {...props}
        className="is-half"
        name="guardian_email"
        label="E-mail"
        optional
        type="email"
        inputMode="email"
      />
    </div>
  );
}

function EmergencyStep(props: StepProps) {
  return (
    <div className="lp-reg-grid">
      <TextField {...props} name="emergency_contact_name" label="Nome" />
      <TextField
        {...props}
        className="is-half"
        name="emergency_contact_relationship"
        label="Relação com você"
        optional
        placeholder="Irmã, amigo, cônjuge…"
      />
      <TextField
        {...props}
        className="is-half"
        name="emergency_contact_phone"
        label="Telefone"
        placeholder="(11) 91234-5678"
        inputMode="tel"
      />
    </div>
  );
}

function ConsentStep({
  form,
  errors,
  onChange,
  consentText,
}: StepProps & { consentText: string }) {
  const summary: [string, string][] = [
    ["Nome", form.social_name ? `${form.full_name} (${form.social_name})` : form.full_name],
    ["Nascimento", form.birth_date],
    ["Celular", form.phone],
    ["E-mail", form.email || "Não informado"],
    [
      "Endereço",
      [form.street, form.number, form.neighborhood, `${form.city}/${form.state}`]
        .filter(Boolean)
        .join(", "),
    ],
    ["Emergência", `${form.emergency_contact_name} · ${form.emergency_contact_phone}`],
  ];
  if (isMinor(form)) summary.push(["Responsável", form.guardian_name]);
  return (
    <div className="lp-reg-grid">
      <dl className="lp-reg-summary">
        {summary.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="lp-reg-field">
        <span className="lp-reg-legend" id="reg-consent-title">
          Termo de consentimento
        </span>
        <div className="lp-reg-consent" tabIndex={0} aria-labelledby="reg-consent-title">
          {consentText}
        </div>
      </div>
      <div className="lp-reg-field">
        <label className="lp-reg-check">
          <input
            type="checkbox"
            checked={form.consent_accepted}
            aria-invalid={errors.consent_accepted ? true : undefined}
            onChange={(event) => onChange("consent_accepted", event.target.checked)}
          />
          <span>Li e aceito o termo de consentimento para o tratamento dos meus dados.</span>
        </label>
        {errors.consent_accepted && (
          <span className="lp-reg-error" role="alert">
            {errors.consent_accepted}
          </span>
        )}
      </div>
    </div>
  );
}

export const STEP_INTRO: Record<StepId, string> = {
  pessoais: "Seus dados de identificação, como aparecem nos documentos.",
  contato: "Para o consultório confirmar horários e falar com você.",
  endereco: "Usado em recibos e documentos do atendimento.",
  responsavel: "Obrigatório para pacientes com menos de 18 anos.",
  emergencia: "Alguém que o consultório possa chamar se precisar.",
  consentimento: "Confira o resumo e leia o termo antes de enviar.",
};

export function RegistrationStep({
  step,
  consentText,
  ...props
}: StepProps & { step: StepId; consentText: string }) {
  switch (step) {
    case "pessoais":
      return <PersonalStep {...props} />;
    case "contato":
      return <ContactStep {...props} />;
    case "endereco":
      return <AddressStep {...props} />;
    case "responsavel":
      return <GuardianStep {...props} />;
    case "emergencia":
      return <EmergencyStep {...props} />;
    case "consentimento":
      return <ConsentStep {...props} consentText={consentText} />;
  }
}
