/** Regras do formulário de assinatura, sem React. O servidor confere tudo de novo. */

export type SignatureField = "name" | "cpf" | "accepted" | "code";

export function formatCpf(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

/** Libera o botão: antes do código, só os dados; depois, os dados e os 6 dígitos. */
export function readyToSign(form: { name: string; cpf: string; accepted: boolean; codeSent: boolean; code: string }): boolean {
  const filled = form.name.trim().split(/\s+/).length >= 2 && form.cpf.replace(/\D/g, "").length === 11 && form.accepted;
  return filled && (!form.codeSent || /^\d{6}$/.test(form.code));
}
