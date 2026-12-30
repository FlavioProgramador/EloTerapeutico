/** Regras do formulário de assinatura, sem React. O servidor confere tudo de novo. */

export type SignatureField = "name" | "cpf" | "accepted" | "code" | "signature";
export type SignatureMethod = "drawn" | "typed";

export function formatCpf(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

/** Libera o botão: antes do código, os dados e a assinatura; depois, também os 6 dígitos. */
export function readyToSign(form: {
  name: string;
  cpf: string;
  accepted: boolean;
  method: SignatureMethod;
  drawn: boolean;
  codeSent: boolean;
  code: string;
}): boolean {
  const filled = form.name.trim().split(/\s+/).length >= 2 && form.cpf.replace(/\D/g, "").length === 11 && form.accepted;
  const signed = form.method === "typed" || form.drawn;
  return filled && signed && (!form.codeSent || /^\d{6}$/.test(form.code));
}
