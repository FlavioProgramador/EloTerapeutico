"use client";

import { useState } from "react";
import { Check, ChevronRight, RotateCcw, Send } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonText } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { type PatientFormSubmission, usePatientFormAnswers, usePatientForms } from "../patient-forms";
import { AnswerList, AttentionNotice } from "./answer-list";
import { LiaSummary } from "./lia-summary";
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
                {item.attention?.length ? (
                  <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs text-danger">Atenção</span>
                ) : null}
                <span
                  className={
                    item.status === "reviewed"
                      ? "rounded-full bg-secondary px-2.5 py-0.5 text-xs text-muted-foreground"
                      : answered
                        ? "rounded-full bg-success-soft px-2.5 py-0.5 text-xs text-success"
                        : "rounded-full bg-warning-soft px-2.5 py-0.5 text-xs text-warning"
                  }
                >
                  {item.status === "reviewed" ? "Revisado" : answered ? "Respondido" : "Aguardando"}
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
  const client = useQueryClient();
  const [reviewed, setReviewed] = useState(submission.status === "reviewed");
  const review = useMutation({
    mutationFn: async (next: boolean) =>
      (await api.post<PatientFormSubmission>(`forms/patients/${patientId}/${submission.id}/review/`, { reviewed: next }))
        .data,
    onSuccess: (data) => {
      setReviewed(data.status === "reviewed");
      void client.invalidateQueries({ queryKey: ["patient-forms", patientId], exact: true });
      void client.invalidateQueries({ queryKey: ["form-responses"] });
      void client.invalidateQueries({ queryKey: ["forms"] });
    },
  });

  async function toggle() {
    try {
      await review.mutateAsync(!reviewed);
      toast.success(reviewed ? "De volta para as novas." : "Marcada como revisada.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível atualizar a resposta."));
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={submission.form_name}
      description={submission.submitted_at ? `Respondido em ${shortDate(submission.submitted_at)}.` : undefined}
    >
      <div className="space-y-4">
        <AttentionNotice items={submission.attention} />
        {query.isLoading ? (
          <SkeletonText className="h-24 rounded-xl" />
        ) : query.isError || !query.data ? (
          <p role="alert" className="text-sm">
            {getPublicErrorMessage(query.error, "Não foi possível abrir as respostas.")}
          </p>
        ) : (
          <AnswerList answers={query.data.answers} />
        )}
        <LiaSummary submissionId={submission.id} isScale={submission.score !== null} />
        <div className="flex justify-end border-t border-border pt-4">
          <Button
            size="sm"
            variant={reviewed ? "outline" : "primary"}
            leftIcon={reviewed ? <RotateCcw className="size-4" /> : <Check className="size-4" />}
            isLoading={review.isPending}
            onClick={() => void toggle()}
          >
            {reviewed ? "Voltar para novas" : "Marcar como revisada"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
