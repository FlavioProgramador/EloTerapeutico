/** Aviso de pagamento em atraso enquanto a carência mantém o acesso. */

export const GRACE_PERIOD_HREF = "/dashboard/assinatura/faturas";

export function gracePeriodMessage(endsAt: string | null | undefined): string {
  const missing = "Ainda não recebemos o pagamento da sua assinatura.";
  const date = endsAt ? new Date(endsAt) : null;
  if (!date || Number.isNaN(date.getTime())) return `${missing} Regularize para não perder o acesso.`;
  return `${missing} Seu acesso continua até ${date.toLocaleDateString("pt-BR")}.`;
}
