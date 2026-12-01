/**
 * Conflito ou feriado que a pessoa pode confirmar: devolve o texto do alerta.
 * Bloqueios e outros erros devolvem null e seguem como erro comum.
 */
export function needsConfirmation(error: unknown): string | null {
  const data = (error as { response?: { data?: unknown } } | null)?.response?.data as Record<string, unknown> | undefined;
  const envelope = data?.error as Record<string, unknown> | undefined;
  const details = (envelope?.details ?? data) as Record<string, unknown> | undefined;
  if (!details?.confirmation) return null;
  const message = Array.isArray(details.start_time) ? details.start_time[0] : details.start_time;
  return typeof message === "string" ? message : "Há um conflito neste horário.";
}
