/**
 * Formulário público de cadastro do paciente: estado, etapas e validação.
 *
 * Módulo puro (sem React) para ser testado com `node --test`. As regras
 * espelham o backend, que continua sendo a validação de verdade.
 */

import {
  isValidCep,
  isValidCpf,
  isValidEmail,
  isValidPhone,
  onlyDigits,
} from "../../lib/masks.ts";

export interface RegistrationForm {
  full_name: string;
  social_name: string;
  birth_date: string; // DD/MM/AAAA
  cpf: string;
  rg: string;
  gender: string;
  marital_status: string;
  profession: string;
  email: string;
  phone: string;
  whatsapp_same: boolean;
  whatsapp: string;
  zip_code: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  guardian_name: string;
  guardian_relationship: string;
  guardian_cpf: string;
  guardian_phone: string;
  guardian_email: string;
  emergency_contact_name: string;
  emergency_contact_relationship: string;
  emergency_contact_phone: string;
  consent_accepted: boolean;
}

export type FieldName = keyof RegistrationForm;
export type FieldErrors = Partial<Record<FieldName, string>>;

export type StepId =
  | "pessoais"
  | "contato"
  | "endereco"
  | "responsavel"
  | "emergencia"
  | "consentimento";

export const STEP_LABELS: Record<StepId, string> = {
  pessoais: "Sobre você",
  contato: "Contato",
  endereco: "Endereço",
  responsavel: "Responsável",
  emergencia: "Emergência",
  consentimento: "Consentimento",
};

export const STEP_FIELDS: Record<StepId, FieldName[]> = {
  pessoais: [
    "full_name",
    "social_name",
    "birth_date",
    "cpf",
    "rg",
    "gender",
    "marital_status",
    "profession",
  ],
  contato: ["email", "phone", "whatsapp_same", "whatsapp"],
  endereco: ["zip_code", "street", "number", "complement", "neighborhood", "city", "state"],
  responsavel: [
    "guardian_name",
    "guardian_relationship",
    "guardian_cpf",
    "guardian_phone",
    "guardian_email",
  ],
  emergencia: [
    "emergency_contact_name",
    "emergency_contact_relationship",
    "emergency_contact_phone",
  ],
  consentimento: ["consent_accepted"],
};

export const UF_OPTIONS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

export const EMPTY_FORM: RegistrationForm = {
  full_name: "",
  social_name: "",
  birth_date: "",
  cpf: "",
  rg: "",
  gender: "",
  marital_status: "",
  profession: "",
  email: "",
  phone: "",
  whatsapp_same: true,
  whatsapp: "",
  zip_code: "",
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  guardian_name: "",
  guardian_relationship: "",
  guardian_cpf: "",
  guardian_phone: "",
  guardian_email: "",
  emergency_contact_name: "",
  emergency_contact_relationship: "",
  emergency_contact_phone: "",
  consent_accepted: false,
};

export function maskDate(value: string) {
  const digits = onlyDigits(value).slice(0, 8);
  return digits
    .replace(/^(\d{2})(\d)/, "$1/$2")
    .replace(/^(\d{2})\/(\d{2})(\d)/, "$1/$2/$3");
}

/** "DD/MM/AAAA" → Date (meia-noite local) ou null se a data não existir. */
export function parseBirthDate(value: string): Date | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

export function toIsoDate(value: string) {
  const date = parseBirthDate(value);
  if (!date) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function ageOn(birth: Date, today: Date) {
  let age = today.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export function isMinor(form: RegistrationForm, today = new Date()) {
  const birth = parseBirthDate(form.birth_date);
  return birth ? ageOn(birth, today) < 18 : false;
}

export function stepsFor(form: RegistrationForm, today = new Date()): StepId[] {
  const steps: StepId[] = ["pessoais", "contato", "endereco"];
  if (isMinor(form, today)) steps.push("responsavel");
  steps.push("emergencia", "consentimento");
  return steps;
}

const required = (value: string) => value.trim().length > 0;

export function validateStep(
  step: StepId,
  form: RegistrationForm,
  today = new Date(),
): FieldErrors {
  const errors: FieldErrors = {};
  const minor = isMinor(form, today);

  if (step === "pessoais") {
    if (form.full_name.trim().length < 3) errors.full_name = "Informe seu nome completo.";
    const birth = parseBirthDate(form.birth_date);
    if (!birth) errors.birth_date = "Informe a data no formato DD/MM/AAAA.";
    else if (birth > today) errors.birth_date = "A data de nascimento não pode estar no futuro.";
    else if (ageOn(birth, today) > 120) errors.birth_date = "Confira a data de nascimento.";
    if (form.cpf && !isValidCpf(form.cpf)) errors.cpf = "Informe um CPF válido.";
    else if (!form.cpf && !minor) errors.cpf = "Informe seu CPF.";
  }

  if (step === "contato") {
    if (form.email && !isValidEmail(form.email)) errors.email = "Informe um e-mail válido.";
    if (!isValidPhone(form.phone)) errors.phone = "Informe um celular com DDD.";
    if (!form.whatsapp_same && form.whatsapp && !isValidPhone(form.whatsapp)) {
      errors.whatsapp = "Informe um WhatsApp com DDD.";
    }
  }

  if (step === "endereco") {
    if (!isValidCep(form.zip_code)) errors.zip_code = "Informe um CEP com 8 dígitos.";
    if (!required(form.street)) errors.street = "Informe a rua.";
    if (!required(form.number)) errors.number = "Informe o número (ou S/N).";
    if (!required(form.neighborhood)) errors.neighborhood = "Informe o bairro.";
    if (!required(form.city)) errors.city = "Informe a cidade.";
    if (!UF_OPTIONS.includes(form.state)) errors.state = "Selecione a UF.";
  }

  if (step === "responsavel" && minor) {
    if (!required(form.guardian_name)) errors.guardian_name = "Informe o nome do responsável legal.";
    if (!required(form.guardian_relationship)) errors.guardian_relationship = "Informe o parentesco.";
    if (!isValidCpf(form.guardian_cpf)) errors.guardian_cpf = "Informe um CPF válido.";
    else if (onlyDigits(form.guardian_cpf) === onlyDigits(form.cpf)) {
      errors.guardian_cpf = "O CPF do responsável deve ser diferente do CPF do paciente.";
    }
    if (!isValidPhone(form.guardian_phone)) errors.guardian_phone = "Informe um telefone com DDD.";
    if (form.guardian_email && !isValidEmail(form.guardian_email)) {
      errors.guardian_email = "Informe um e-mail válido.";
    }
  }

  if (step === "emergencia") {
    if (!required(form.emergency_contact_name)) {
      errors.emergency_contact_name = "Informe o nome de quem podemos chamar.";
    }
    if (!isValidPhone(form.emergency_contact_phone)) {
      errors.emergency_contact_phone = "Informe um telefone com DDD.";
    }
  }

  if (step === "consentimento" && !form.consent_accepted) {
    errors.consent_accepted = "Para enviar, é preciso aceitar o termo.";
  }

  return errors;
}

/** Corpo do POST público (o token entra à parte). */
export function toPayload(form: RegistrationForm, consentVersion: string, today = new Date()) {
  const minor = isMinor(form, today);
  return {
    full_name: form.full_name.trim(),
    social_name: form.social_name.trim(),
    birth_date: toIsoDate(form.birth_date),
    cpf: onlyDigits(form.cpf),
    rg: form.rg.trim(),
    gender: form.gender,
    marital_status: form.marital_status,
    profession: form.profession.trim(),
    email: form.email.trim(),
    phone: onlyDigits(form.phone),
    whatsapp: form.whatsapp_same ? onlyDigits(form.phone) : onlyDigits(form.whatsapp),
    address: {
      zip_code: onlyDigits(form.zip_code),
      street: form.street.trim(),
      number: form.number.trim(),
      complement: form.complement.trim(),
      neighborhood: form.neighborhood.trim(),
      city: form.city.trim(),
      state: form.state,
    },
    guardian_name: minor ? form.guardian_name.trim() : "",
    guardian_relationship: minor ? form.guardian_relationship.trim() : "",
    guardian_cpf: minor ? onlyDigits(form.guardian_cpf) : "",
    guardian_phone: minor ? onlyDigits(form.guardian_phone) : "",
    guardian_email: minor ? form.guardian_email.trim() : "",
    emergency_contact_name: form.emergency_contact_name.trim(),
    emergency_contact_relationship: form.emergency_contact_relationship.trim(),
    emergency_contact_phone: onlyDigits(form.emergency_contact_phone),
    consent_accepted: form.consent_accepted,
    consent_version: consentVersion,
  };
}

/** Erros do backend ({campo: [msg]} ou address.{campo}) → campos do formulário. */
export function mapServerErrors(payload: unknown): FieldErrors {
  const errors: FieldErrors = {};
  if (!payload || typeof payload !== "object") return errors;
  const first = (value: unknown) =>
    Array.isArray(value) ? String(value[0] ?? "") : typeof value === "string" ? value : "";
  for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
    if (key === "address" && value && typeof value === "object" && !Array.isArray(value)) {
      for (const [sub, subValue] of Object.entries(value as Record<string, unknown>)) {
        if (sub in EMPTY_FORM) errors[sub as FieldName] = first(subValue);
      }
    } else if (key in EMPTY_FORM) {
      errors[key as FieldName] = first(value);
    }
  }
  return errors;
}

export function firstStepWithError(steps: StepId[], errors: FieldErrors): StepId | null {
  return steps.find((step) => STEP_FIELDS[step].some((field) => errors[field])) ?? null;
}
