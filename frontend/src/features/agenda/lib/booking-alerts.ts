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

const SKIP_REASONS = { conflict: "horário ocupado", working_hours: "fora do expediente" };

/** Texto com as datas que a série pulou, por motivo; null quando nenhuma ficou de fora. */
export function skippedOccurrencesNotice(
  skipped: ReadonlyArray<{ date: string; reason: keyof typeof SKIP_REASONS }> = [],
): string | null {
  const parts = (Object.keys(SKIP_REASONS) as Array<keyof typeof SKIP_REASONS>).flatMap((reason) => {
    const dates = skipped
      .filter((item) => item.reason === reason)
      .map((item) => item.date.split("-").reverse().join("/"));
    return dates.length ? [`${SKIP_REASONS[reason]}: ${dates.join(", ")}`] : [];
  });
  return parts.length ? `Sem sessão em ${parts.join("; ")}.` : null;
}
