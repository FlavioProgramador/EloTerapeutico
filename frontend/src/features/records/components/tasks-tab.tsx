"use client";

import { type FormEvent, useId, useState } from "react";
import { ListChecks, Send, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { cn, extractApiError, todayISO } from "@/lib/utils";

import { useArchivePatientTask, usePatientTasks, useSendPatientTask } from "../hooks/use-patient-tasks";
import { type PatientTask, taskState } from "../patient-tasks";

const TONE = {
  done: "bg-success-soft text-success",
  late: "bg-warning-soft text-warning",
  open: "bg-primary-soft text-primary",
  muted: "bg-secondary text-muted-foreground",
};

/** Tarefas de casa: o que foi enviado ao portal e o que o paciente respondeu. */
export function TasksTab({ patientId }: { patientId: number }) {
  const tasks = usePatientTasks(patientId);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-label="Tarefas enviadas" className="grid gap-3">
        {tasks.isLoading ? (
          <div className="h-40 animate-pulse rounded-2xl bg-muted" aria-busy="true" aria-label="Carregando tarefas" />
        ) : tasks.isError ? (
          <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-center text-sm">
            <p>Não foi possível carregar as tarefas.</p>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => void tasks.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : tasks.data?.length ? (
          tasks.data.map((task) => <TaskCard key={task.id} task={task} patientId={patientId} />)
        ) : (
          <EmptyState
            icon={<ListChecks className="h-6 w-6" />}
            title="Nenhuma tarefa enviada"
            description="Combine algo para fazer entre as sessões. O paciente vê no portal e pode responder por lá."
          />
        )}
      </section>
      <NewTask patientId={patientId} />
    </div>
  );
}

function TaskCard({ task, patientId }: { task: PatientTask; patientId: number }) {
  const archive = useArchivePatientTask(patientId);
  const confirm = useConfirm();
  const state = taskState(task, todayISO());

  const remove = async () => {
    if (
      await confirm({
        title: "Retirar do portal?",
        description: "O paciente deixa de ver a tarefa. Ela e a resposta continuam aqui.",
        confirmLabel: "Retirar",
        tone: "danger",
      })
    ) {
      archive.mutate(task.id);
    }
  };

  return (
    <article aria-label={task.title} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-words text-[15px] font-medium">{task.title}</h3>
        <span className={cn("rounded-full px-2.5 py-1 text-xs", TONE[state.tone])}>{state.text}</span>
      </div>
      {task.instructions ? <p className="mt-2 whitespace-pre-line break-words text-sm text-muted-foreground">{task.instructions}</p> : null}
      {task.comment ? (
        <div className="mt-3 rounded-xl bg-secondary px-3.5 py-3 text-sm">
          <p className="text-xs text-muted-foreground">Comentário do paciente</p>
          <p className="mt-1 whitespace-pre-line break-words">{task.comment}</p>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Enviada em {new Date(task.created_at).toLocaleDateString("pt-BR")} por {task.created_by_name}
        </span>
        {task.status !== "archived" ? (
          <button
            type="button"
            onClick={() => void remove()}
            disabled={archive.isPending}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Retirar do portal
          </button>
        ) : null}
      </div>
    </article>
  );
}

function NewTask({ patientId }: { patientId: number }) {
  const ids = useId();
  const send = useSendPatientTask(patientId);
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notify, setNotify] = useState(true);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send.mutate(
      { title, instructions, due_date: dueDate || null, notify },
      {
        onSuccess: () => {
          setTitle("");
          setInstructions("");
          setDueDate("");
        },
      },
    );
  };

  return (
    <form onSubmit={submit} aria-label="Nova tarefa" className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div>
        <h3 className="text-base font-medium">Nova tarefa</h3>
        <p className="mt-1 text-[13px] text-muted-foreground">O paciente lê tudo o que você escrever aqui. Nada do prontuário vai junto.</p>
      </div>
      <div>
        <label htmlFor={`${ids}-title`} className="text-sm font-medium">Título</label>
        <input id={`${ids}-title`} value={title} maxLength={160} required onChange={(event) => setTitle(event.target.value)} placeholder="Ex.: registro de pensamentos" className={cn("mt-1.5", fieldControlClass)} />
      </div>
      <div>
        <label htmlFor={`${ids}-text`} className="text-sm font-medium">Orientação <span className="font-normal text-muted-foreground">(opcional)</span></label>
        <textarea id={`${ids}-text`} value={instructions} maxLength={4000} onChange={(event) => setInstructions(event.target.value)} className={cn("mt-1.5 min-h-32", fieldTextareaClass)} />
      </div>
      <div>
        <label htmlFor={`${ids}-due`} className="text-sm font-medium">Prazo <span className="font-normal text-muted-foreground">(opcional)</span></label>
        <input id={`${ids}-due`} type="date" value={dueDate} min={todayISO()} onChange={(event) => setDueDate(event.target.value)} className={cn("mt-1.5", fieldControlClass)} />
      </div>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} className="mt-0.5 size-4 accent-primary" />
        <span>Avisar por e-mail, sem dizer o que é</span>
      </label>
      {send.isError ? <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">{extractApiError(send.error)}</p> : null}
      <Button type="submit" leftIcon={<Send className="h-4 w-4" />} isLoading={send.isPending} disabled={!title.trim()}>
        Enviar ao paciente
      </Button>
    </form>
  );
}
