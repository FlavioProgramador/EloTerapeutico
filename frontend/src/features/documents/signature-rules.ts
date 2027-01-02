import type { DocumentSignature, GeneratedDocument } from "./types";

function shortDate(value: string) {
  return new Date(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/** Dá para pedir assinatura: PDF pronto e ainda não assinado. */
export function canRequestSignature(document: Pick<GeneratedDocument, "status" | "signature">): boolean {
  return document.status === "completed" && document.signature?.status !== "signed";
}

/**
 * Gerar o PDF precisa perguntar sobre a assinatura do profissional? Sem saber se há uma cadastrada
 * (carregando ou com erro), pergunta: o PDF pronto não pode ser gerado de novo.
 */
export function asksAboutSignature(
  document: Pick<GeneratedDocument, "can_include_signature">,
  mine: { has_signature: boolean } | undefined,
): boolean {
  return Boolean(document.can_include_signature) && mine?.has_signature !== false;
}

/** O que mostrar na lista sobre o pedido de assinatura. */
export function signatureLabel(signature: DocumentSignature): { text: string; detail: string } {
  const who = signature.signer_role === "guardian" ? " pelo responsável" : "";
  if (signature.status === "signed") {
    return { text: `Assinado${who}${signature.signed_at ? ` em ${shortDate(signature.signed_at)}` : ""}`, detail: "" };
  }
  if (signature.status === "declined") {
    return { text: `Assinatura recusada${who}`, detail: signature.decline_reason?.trim() ?? "" };
  }
  if (signature.status === "expired") return { text: "Pedido de assinatura vencido", detail: "Peça de novo para gerar outro link" };
  return { text: "Aguardando assinatura", detail: `Até ${shortDate(signature.expires_at)}` };
}
