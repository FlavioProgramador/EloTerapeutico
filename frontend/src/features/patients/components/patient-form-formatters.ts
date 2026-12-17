export function formatCpf(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatCep(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return digits.replace(/^(\d{5})(\d)/, "$1-$2");
}

export function formatMoney(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 10);
  if (!digits) return "";
  return (Number(digits) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export type PatientFieldMask = "cpf" | "phone" | "cep" | "money";

/** Aplica a máscara de exibição de um campo do cadastro de paciente. */
export function applyPatientMask(mask: PatientFieldMask | undefined, value: string) {
  if (mask === "cpf") return formatCpf(value);
  if (mask === "phone") return formatPhone(value);
  if (mask === "cep") return formatCep(value);
  if (mask === "money") return formatMoney(value);
  return value;
}

export function decimalToCurrency(value?: string) {
  if (!value) return "";
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "";
}

export function currencyToDecimal(value?: string) {
  if (!value) return "0.00";
  const number = Number(value.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(number) ? number.toFixed(2) : "0.00";
}
