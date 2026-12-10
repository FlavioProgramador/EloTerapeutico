"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Copy, ExternalLink, Mail, Printer, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SkeletonText } from "@/components/ui/skeleton";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { type FormResponseRow, useResponseActions } from "../form-responses";
import { usePatientFormAnswers } from "../patient-forms";
import { printAnswers } from "../print-answers";
import { AnswerList, AttentionNotice } from "./answer-list";
import { LiaSummary } from "./lia-summary";

/** As respostas de um envio, com revisar, abrir o prontuário e imprimir. */
export function ResponseReader({
  formId,
  formName,
  row,
  onReviewed,
}: {
  formId: number;
  formName: string;
  row: FormResponseRow;
  onReviewed: () => void;
}) {
  const patient = row.patient;
  const answers = usePatientFormAnswers(patient?.id ?? 0, row.id);
  const { review } = useResponseActions(formId);
  if (!patient) return null;
  const reviewed = row.status === "reviewed";

  async function toggle() {
    if (!patient) return;
    try {
      await review.mutateAsync({ patientId: patient.id, submissionId: row.id, reviewed: !reviewed });
      toast.success(reviewed ? "De volta para as novas." : "Marcada como revisada.");
      onReviewed();
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível atualizar a resposta."));
    }
  }

  function print() {
    if (!answers.data || !patient) return;
    const opened = printAnswers({
      formName,
      patientName: patient.name,
      submittedAt: row.submitted_at,
      score: row.score,
      scoreBand: row.score_band,
      answers: answers.data.answers,
    });
    if (!opened) toast.error("O navegador bloqueou a janela de impressão. Libere pop-ups para este site.");
  }

  return (
    <section
      aria-label={`Respostas de ${patient.name}`}
      className="flex flex-col gap-4 rounded-2xl border border-border bg-background/40 p-4 sm:p-5"
    >
      <div>
        <p className="text-sm font-semibold">{patient.name}</p>
        <p className="text-[13px] text-muted-foreground">
          {row.submitted_at ? `Respondido em ${new Date(row.submitted_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "Respondido"}
          {row.score !== null ? ` · ${row.score} pontos (${row.score_band})` : ""}
        </p>
      </div>
      <AttentionNotice items={row.attention} />
      {answers.isLoading ? (
        <SkeletonText className="h-28 rounded-xl" />
      ) : answers.isError || !answers.data ? (
        <p role="alert" className="text-sm">
          {getPublicErrorMessage(answers.error, "Não foi possível abrir as respostas.")}
        </p>
      ) : (
        <AnswerList answers={answers.data.answers} />
      )}
      <LiaSummary submissionId={row.id} isScale={row.score !== null} />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={reviewed ? "outline" : "primary"}
          leftIcon={reviewed ? <RotateCcw className="size-4" /> : <Check className="size-4" />}
          isLoading={review.isPending}
          onClick={() => void toggle()}
        >
          {reviewed ? "Voltar para novas" : "Marcar como revisada"}
        </Button>
        <Link
          href={`/dashboard/records/${patient.id}?tab=forms`}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[13px] font-medium text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ExternalLink className="size-4" aria-hidden="true" /> Abrir prontuário
        </Link>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Printer className="size-4" />}
          disabled={!answers.data}
          onClick={print}
        >
          Imprimir
        </Button>
      </div>
    </section>
  );
}

/** Para quem ainda não respondeu: novo link, lembrete por e-mail ou cancelar. */
export function WaitingActions({
  formId,
  patientId,
  submissionId,
  patientName,
}: {
  formId: number;
  patientId: number;
  submissionId: number;
  patientName: string;
}) {
  const confirm = useConfirm();
  const { link, email, cancel } = useResponseActions(formId);
  const [copied, setCopied] = useState(false);
  const target = { patientId, submissionId };

  async function copyLink() {
    try {
      const issued = await link.mutateAsync(target);
      await navigator.clipboard.writeText(new URL(issued.path, window.location.origin).toString());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
      toast.success("Link novo copiado. Ele vale por 7 dias.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível copiar o link."));
    }
  }

  async function remind() {
    try {
      await email.mutateAsync(target);
      toast.success("Lembrete na fila de envio.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível enviar o lembrete."));
    }
  }

  async function stop() {
    const sure = await confirm({
      title: `Cancelar o envio para ${patientName}?`,
      description: "Os links param de funcionar e os lembretes pendentes não saem. Dá para enviar de novo depois.",
      confirmLabel: "Cancelar envio",
      tone: "danger",
    });
    if (!sure) return;
    try {
      await cancel.mutateAsync(target);
      toast.success("Envio cancelado.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível cancelar o envio."));
    }
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      <Button
        size="sm"
        variant="outline"
        leftIcon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        isLoading={link.isPending}
        onClick={() => void copyLink()}
      >
        {copied ? "Copiado" : "Copiar link"}
      </Button>
      <Button size="sm" variant="outline" leftIcon={<Mail className="size-4" />} isLoading={email.isPending} onClick={() => void remind()}>
        Lembrar por e-mail
      </Button>
      <Button
        size="sm"
        variant="ghost"
        leftIcon={<XCircle className="size-4" />}
        aria-label={`Cancelar envio para ${patientName}`}
        isLoading={cancel.isPending}
        onClick={() => void stop()}
      >
        Cancelar
      </Button>
    </div>
  );
}
