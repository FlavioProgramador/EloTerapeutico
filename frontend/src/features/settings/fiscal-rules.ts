/** Regras de tela da nota fiscal, sem dependência de React. */

export type ChecklistId = "document" | "city" | "regime" | "service" | "enabled";

export interface ChecklistStep {
  id: ChecklistId;
  done: boolean;
}

export const CHECKLIST_TEXT: Record<ChecklistId, { title: string; note: string }> = {
  document: { title: "CNPJ ou CPF da clínica", note: "Quem emite a nota." },
  city: { title: "Código IBGE do município", note: "São 7 números." },
  regime: { title: "Regime tributário", note: "Se não souber, pergunte à contabilidade." },
  service: { title: "Serviço prestado", note: "Item da lista ou código nacional." },
  enabled: { title: "Nota fiscal ativada", note: "Ative quando o resto estiver pronto." },
};

export function checklistProgress(steps: ChecklistStep[]) {
  return { done: steps.filter((step) => step.done).length, total: steps.length, next: steps.find((step) => !step.done)?.id };
}

export interface InvoiceDocument {
  kind: "nfse" | "receita_saude";
  number: string;
  issued_on: string;
  link: string;
  has_file: boolean;
  amount: string;
  outdated: boolean;
}

export interface InvoiceCharge {
  id: number;
  paid_on: string;
  amount: string;
  title: string;
  patient_name: string;
  therapist_name: string;
  payer_name: string;
  payer_cpf: string;
  refunded: boolean;
  document: InvoiceDocument | null;
}

/** O que pede uma ação da pessoa vem primeiro: corrigir, depois emitir. */
export type ChargeState = "attention" | "pending" | "invoice" | "receipt";

export function chargeState(charge: InvoiceCharge): ChargeState {
  if (!charge.document) return "pending";
  if (charge.refunded || charge.document.outdated) return "attention";
  return charge.document.kind === "nfse" ? "invoice" : "receipt";
}

const ORDER: ChargeState[] = ["attention", "pending", "invoice", "receipt"];

export function sortCharges(charges: InvoiceCharge[]): InvoiceCharge[] {
  return [...charges].sort(
    (a, b) => ORDER.indexOf(chargeState(a)) - ORDER.indexOf(chargeState(b)) || a.paid_on.localeCompare(b.paid_on) || a.id - b.id,
  );
}

export function monthTotals(charges: InvoiceCharge[]) {
  const totals = { pending: 0, invoice: 0, receipt: 0, attention: 0 };
  // Em centavos, para a soma não acumular erro de arredondamento.
  for (const charge of charges) {
    // Estornada não é receita do mês; só aparece para lembrar de cancelar o documento.
    if (charge.refunded) totals.attention += 1;
    else if (charge.document?.outdated) totals.attention += 1;
    if (charge.refunded) continue;
    const key = !charge.document ? "pending" : charge.document.kind === "nfse" ? "invoice" : "receipt";
    totals[key] += Math.round(Number(charge.amount) * 100);
  }
  return { pending: totals.pending / 100, invoice: totals.invoice / 100, receipt: totals.receipt / 100, attention: totals.attention };
}

/** Só https: o link da nota é aberto em outra aba. */
export function isSafeLink(link: string): boolean {
  try {
    return new URL(link).protocol === "https:";
  } catch {
    return false;
  }
}

/** Confere o nome como o servidor: sem diferença de maiúsculas nem de espaços. */
export function sameClinicName(typed: string, name: string): boolean {
  const clean = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  return clean(typed) !== "" && clean(typed) === clean(name);
}
