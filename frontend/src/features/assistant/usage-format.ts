/** Formatação do painel de uso da Lia. Puro, sem imports do app, para rodar em `node --test`. */

const FAILURE_LABELS: Record<string, string> = {
  http_429: "O provedor de IA pediu para esperar",
  sem_ferramentas: "O modelo não aceitou as consultas da Lia",
  http_404: "Modelo não encontrado no provedor",
  sem_resposta: "O provedor não respondeu a tempo",
  resposta_invalida: "Resposta ilegível do provedor",
  resposta_vazia: "O provedor respondeu vazio",
  interrompida: "A resposta foi interrompida no meio",
};

export function numberLabel(value: number): string {
  return new Intl.NumberFormat("pt-BR").format(value);
}

/** Custo vem como texto decimal do backend; nulo quando não há preço configurado. */
export function costLabel(cost: string | null, currency: string): string {
  if (cost === null) return "—";
  const value = Number(cost);
  if (!Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: value > 0 && value < 0.01 ? 4 : 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** Percentual do limite usado, de 0 a 100. */
export function limitShare(used: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used * 100) / max)));
}

export function failureLabel(status: string, error: string): string {
  if (status === "rate_limited") return FAILURE_LABELS.http_429;
  if (FAILURE_LABELS[error]) return FAILURE_LABELS[error];
  const http = /^http_(\d{3})$/.exec(error);
  if (http) return `O provedor recusou o pedido (erro ${http[1]})`;
  return "Falha ao falar com o provedor de IA";
}
