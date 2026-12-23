import type { AssistantAction } from "./api";

/** Mensagens que ainda esperam confirmação. */
export function pendingMessages(actions: AssistantAction[] | undefined): AssistantAction[] {
  return (actions ?? []).filter((action) => action.kind === "mensagem" && action.status === "proposed");
}

export function toEmail(action: AssistantAction): AssistantAction {
  const subject = String(action.payload.subject ?? "").trim() || "Mensagem do consultório";
  return { ...action, payload: { ...action.payload, channel: "email", subject } };
}

/** "Para: Fulana" vira "Fulana". */
export function recipientName(action: AssistantAction): string {
  const line = action.summary.find((item) => item.startsWith("Para: "));
  return line ? line.slice("Para: ".length) : "Paciente";
}

export interface BulkFailure {
  id: string;
  name: string;
  reason: string;
}

/** Envia uma por vez. Quem falha não interrompe as outras e continua pendente. */
export async function sendAll(
  actions: AssistantAction[],
  send: (action: AssistantAction) => Promise<void>,
  reasonOf: (error: unknown) => string,
  onProgress: (finished: number) => void = () => undefined,
): Promise<BulkFailure[]> {
  const failures: BulkFailure[] = [];
  for (const [index, action] of actions.entries()) {
    try {
      if (String(action.payload.body ?? "").trim().length < 5) throw new Error("EMPTY_MESSAGE");
      await send(action);
    } catch (error) {
      const empty = error instanceof Error && error.message === "EMPTY_MESSAGE";
      failures.push({ id: action.id, name: recipientName(action), reason: empty ? "A mensagem está vazia." : reasonOf(error) });
    }
    onProgress(index + 1);
  }
  return failures;
}
