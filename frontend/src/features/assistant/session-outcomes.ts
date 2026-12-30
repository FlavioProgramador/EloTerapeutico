/** Regras do cartão "Registrar como foram as sessões". */
export type SessionOutcome = "completed" | "missed";

export interface SessionRow {
  id: number;
  /** Paciente e horário, já com o nome que a pessoa pode ver. */
  label: string;
  outcome: SessionOutcome | null;
  /** Já registrada na agenda por este cartão: não muda mais. */
  registered?: boolean;
}

export const OUTCOME_ROUTE = { completed: "complete", missed: "mark-no-show" } as const;

export function sessionRows(value: unknown): SessionRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const row = item as Partial<SessionRow> | null;
    if (!row || !Number.isInteger(row.id)) return [];
    const outcome = row.outcome === "completed" || row.outcome === "missed" ? row.outcome : null;
    return [{ id: Number(row.id), label: String(row.label ?? `Sessão ${row.id}`), outcome, ...(row.registered ? { registered: true } : {}) }];
  });
}

/** Marcadas que ainda não foram registradas. */
export function markedRows(rows: SessionRow[]) {
  return rows.filter((row): row is SessionRow & { outcome: SessionOutcome } => row.outcome !== null && !row.registered);
}

export function withRegistered(rows: SessionRow[], done: number[]): SessionRow[] {
  return rows.map((row) => (done.includes(row.id) ? { ...row, registered: true } : row));
}

/** O que o servidor guarda do cartão: todas as marcas e quais já foram registradas. */
export function sessionProgress(rows: SessionRow[]) {
  const outcomes: Record<string, SessionOutcome> = {};
  for (const row of rows) if (row.outcome) outcomes[String(row.id)] = row.outcome;
  return { outcomes, registered: rows.filter((row) => row.registered).map((row) => row.id) };
}

/** Clicar de novo na opção escolhida deixa a sessão em branco. */
export function toggleOutcome(rows: SessionRow[], id: number, outcome: SessionOutcome): SessionRow[] {
  return rows.map((row) => (row.id === id ? { ...row, outcome: row.outcome === outcome ? null : outcome } : row));
}

/** Registra uma por vez, pela rota da agenda. Quem falha não interrompe as outras. */
export async function registerOutcomes(
  rows: SessionRow[],
  register: (id: number, route: (typeof OUTCOME_ROUTE)[SessionOutcome]) => Promise<unknown>,
  reasonOf: (error: unknown) => string,
) {
  const done: number[] = [];
  const failures: Array<{ id: number; label: string; reason: string }> = [];
  for (const row of markedRows(rows)) {
    try {
      await register(row.id, OUTCOME_ROUTE[row.outcome]);
      done.push(row.id);
    } catch (error) {
      failures.push({ id: row.id, label: row.label, reason: reasonOf(error) });
    }
  }
  return { done, failures };
}

export function registeredText(count: number) {
  return count === 1 ? "1 sessão registrada." : `${count} sessões registradas.`;
}
