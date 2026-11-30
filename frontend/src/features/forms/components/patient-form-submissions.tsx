"use client";

import { useState } from "react";
import { ChevronRight, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonText } from "@/components/ui/skeleton";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { answerText, type PatientFormSubmission, usePatientFormAnswers, usePatientForms } from "../patient-forms";
import { SendFormModal, type SendFormPatient } from "./send-form-modal";

const shortDate = (value: string) => new Date(value).toLocaleDateString("pt-BR");

/** Formulários enviados ao paciente, com as respostas, dentro do prontuário. */
export function PatientFormSubmissions({ patient }: { patient: SendFormPatient }) {
  const query = usePatientForms(patient.id);
  const [sending, setSending] = useState(false);
  const [reading, setReading] = useState<PatientFormSubmission | null>(null);

  if (query.isLoading) return <SkeletonText className="h-24 rounded-2xl" />;
  if (query.isError || !query.data) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 text-sm">
        {getPublicErrorMessage(query.error, "Não foi possível carregar os formulários enviados.")}
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
          Tentar de novo
        </Button>
      </div>
    );
  }
  const { submissions, can_send: canSend } = query.data;

  return (
    <section aria-labelledby="sent-forms-title" className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="sent-forms-title" className="text-sm font-semibold">
          Enviados ao paciente
        </h3>
        {canSend ? (
          <Button size="sm" leftIcon={<Send className="size-4" />} onClick={() => setSending(true)}>
            Enviar formulário
          </Button>
        ) : null}
      </div>
      {submissions.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nenhum formulário enviado ainda.{canSend ? " Envie um link e as respostas aparecem aqui." : ""}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {submissions.map((item) => {
            const answered = item.status !== "draft";
            const content = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.form_name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {answered && item.submitted_at
                      ? `Respondido em ${shortDate(item.submitted_at)}`
                      : `Enviado em ${shortDate(item.sent_at)}`}
                    {item.score !== null ? ` · ${item.score} ${item.score === 1 ? "ponto" : "pontos"} (${item.score_band})` : ""}
                  </span>
                </span>
                <span
                  className={
                    answered
                      ? "rounded-full bg-success-soft px-2.5 py-0.5 text-xs text-success"
                      : "rounded-full bg-warning-soft px-2.5 py-0.5 text-xs text-warning"
                  }
                >
                  {answered ? "Respondido" : "Aguardando"}
                </span>
              </>
            );
            return (
              <li key={item.id}>
                {answered ? (
                  <button
                    type="button"
                    onClick={() => setReading(item)}
                    className="flex w-full items-center gap-3 rounded-lg py-3 text-left transition hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {content}
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </button>
                ) : (
                  <span className="flex items-center gap-3 py-3">{content}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {sending ? <SendFormModal patient={patient} onClose={() => setSending(false)} /> : null}
      {reading ? <AnswersModal patientId={patient.id} submission={reading} onClose={() => setReading(null)} /> : null}
    </section>
  );
}

function AnswersModal({
  patientId,
  submission,
  onClose,
}: {
  patientId: number;
  submission: PatientFormSubmission;
  onClose: () => void;
}) {
  const query = usePatientFormAnswers(patientId, submission.id);
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={submission.form_name}
      description={submission.submitted_at ? `Respondido em ${shortDate(submission.submitted_at)}.` : undefined}
    >
      {query.isLoading ? (
        <SkeletonText className="h-24 rounded-xl" />
      ) : query.isError || !query.data ? (
        <p role="alert" className="text-sm">
          {getPublicErrorMessage(query.error, "Não foi possível abrir as respostas.")}
        </p>
      ) : (
        <dl className="space-y-4">
          {query.data.answers.map((answer) =>
            answer.type === "heading" ? (
              <div key={answer.id} className="border-b border-border pb-1 text-sm font-semibold">
                {answer.label}
              </div>
            ) : (
              <div key={answer.id}>
                <dt className="text-xs text-muted-foreground">{answer.label}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{answerText(answer)}</dd>
              </div>
            ),
          )}
        </dl>
      )}
    </Modal>
  );
}
