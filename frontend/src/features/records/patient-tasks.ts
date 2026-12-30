/** Tarefas de casa enviadas ao paciente pelo portal. */

export type PatientTaskStatus = "open" | "done" | "archived";

export interface PatientTask {
  id: number;
  title: string;
  instructions: string;
  due_date: string | null;
  status: PatientTaskStatus;
  comment: string;
  responded_at: string | null;
  done_at: string | null;
  archived_at: string | null;
  created_by_name: string;
  created_at: string;
}

export interface NewPatientTask {
  title: string;
  instructions: string;
  due_date: string | null;
  notify: boolean;
}

function day(value: string) {
  const date = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/** Situação em uma linha. `today` vem de fora (AAAA-MM-DD) para o prazo valer no dia da pessoa. */
export function taskState(
  task: Pick<PatientTask, "status" | "due_date" | "done_at">,
  today: string,
): { text: string; tone: "done" | "late" | "open" | "muted" } {
  if (task.status === "archived") return { text: "Retirada do portal", tone: "muted" };
  if (task.status === "done") return { text: `Feita${task.done_at ? ` em ${day(task.done_at)}` : ""}`, tone: "done" };
  if (!task.due_date) return { text: "Aguardando o paciente", tone: "open" };
  if (task.due_date < today) return { text: `Prazo venceu em ${day(task.due_date)}`, tone: "late" };
  return { text: `Aguardando, prazo ${day(task.due_date)}`, tone: "open" };
}
