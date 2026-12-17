type Options = ReadonlyArray<readonly [string, string]>;

const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

export const UF_OPTIONS: Options = [["", "UF"], ...UFS.map((uf) => [uf, uf] as const)];

export const PAYER_OPTIONS: Options = [
  ["private", "Particular"],
  ["insurance", "Convênio"],
];

export const REMINDER_RECIPIENT_OPTIONS: Options = [
  ["patient", "Paciente"],
  ["financial_responsible", "Responsável financeiro"],
  ["both", "Ambos"],
  ["none", "Não enviar"],
];

export const FINANCIAL_MARITAL_OPTIONS: Options = [
  ["", "Selecione..."],
  ["single", "Solteiro(a)"],
  ["married", "Casado(a)"],
  ["divorced", "Divorciado(a)"],
  ["widowed", "Viúvo(a)"],
  ["other", "Outro"],
];

export const PATIENT_MARITAL_OPTIONS: Options = [
  ["", "Não informado"],
  ["single", "Solteiro(a)"],
  ["married", "Casado(a)"],
  ["divorced", "Divorciado(a)"],
  ["widowed", "Viúvo(a)"],
  ["other", "Outro"],
];

export const GENDER_OPTIONS: Options = [
  ["N", "Prefiro não informar"],
  ["F", "Feminino"],
  ["M", "Masculino"],
  ["O", "Outro"],
];

export const ATTENDANCE_TYPE_OPTIONS: Options = [
  ["individual", "Individual"],
  ["couple", "Casal"],
  ["family", "Familiar"],
  ["group", "Grupo"],
  ["other", "Outro"],
];

export const MODALITY_OPTIONS: Options = [
  ["in_person", "Presencial"],
  ["online", "Online"],
  ["hybrid", "Híbrido"],
];

export const FREQUENCY_OPTIONS: Options = [
  ["", "Não definida"],
  ["weekly", "Semanal"],
  ["biweekly", "Quinzenal"],
  ["monthly", "Mensal"],
  ["as_needed", "Conforme necessidade"],
];
