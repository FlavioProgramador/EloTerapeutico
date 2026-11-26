"use client";

import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  FileClock,
  Link2,
  UserRoundCheck,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { SkeletonText } from "@/components/ui/skeleton";

import {
  registrationErrorMessage,
  useRegistrationReview,
  useRegistrationStatus,
  useReviewRegistration,
} from "../hooks/use-patient-registration";
import type {
  RegistrationLinkPatient,
  RegistrationState,
} from "../types/registration.types";
import { RegistrationLinkModal } from "./registration-link-modal";

interface Props {
  patient: RegistrationLinkPatient;
  canManage: boolean;
  /** Abre a revisão direto (link da notificação: ?cadastro=revisar). */
  openReviewOnLoad?: boolean;
}

const STATE_COPY: Record<
  RegistrationState,
  { badge: string; variant: "primary" | "success" | "warning" | "muted" }
> = {
  none: { badge: "Não enviado", variant: "muted" },
  sent: { badge: "Link enviado", variant: "primary" },
  expired: { badge: "Link expirado", variant: "warning" },
  submitted: { badge: "Preenchido · revisar", variant: "warning" },
  applied: { badge: "Cadastro aplicado", variant: "success" },
  discarded: { badge: "Envio descartado", variant: "muted" },
};

function formatDateTime(value?: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PatientRegistrationCard({ patient, canManage, openReviewOnLoad }: Props) {
  const statusQuery = useRegistrationStatus(patient.id);
  const [linkOpen, setLinkOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [autoOpened, setAutoOpened] = useState(false);
  const status = statusQuery.data;

  if (openReviewOnLoad && !autoOpened && status?.status === "submitted") {
    setAutoOpened(true);
    setReviewOpen(true);
  }

  const copy = status ? STATE_COPY[status.status] : null;

  let description = "";
  if (status) {
    switch (status.status) {
      case "none":
        description =
          "O paciente ainda não recebeu o link para preencher o próprio cadastro.";
        break;
      case "sent":
        description = `Enviado em ${formatDateTime(status.invite?.created_at)}. Válido até ${formatDateTime(status.invite?.expires_at)}.`;
        break;
      case "expired":
        description = `O link venceu em ${formatDateTime(status.invite?.expires_at)} sem ser preenchido.`;
        break;
      case "submitted":
        description = `O paciente preencheu em ${formatDateTime(status.submission?.submitted_at)}. Nada foi alterado ainda: revise antes de aplicar.`;
        break;
      case "applied":
        description = `Dados do paciente aplicados ao cadastro em ${formatDateTime(status.submission?.reviewed_at)}.`;
        break;
      case "discarded":
        description = `O envio foi descartado em ${formatDateTime(status.submission?.reviewed_at)}.`;
        break;
    }
  }

  const Icon =
    status?.status === "submitted"
      ? FileClock
      : status?.status === "applied"
        ? UserRoundCheck
        : status?.status === "expired"
          ? Clock3
          : Link2;

  return (
    <section
      className={`rounded-xl border bg-card p-5 ${
        status?.status === "submitted" ? "border-primary/40" : "border-border"
      }`}
      aria-labelledby="registration-card-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h2
          id="registration-card-title"
          className="flex items-center gap-2 text-base font-semibold"
        >
          <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
          Cadastro pelo paciente
        </h2>
        {copy && <Badge variant={copy.variant}>{copy.badge}</Badge>}
      </div>

      {statusQuery.isLoading ? (
        <div className="mt-4 space-y-2">
          <SkeletonText />
          <SkeletonText className="w-1/2" />
        </div>
      ) : statusQuery.isError ? (
        <div className="mt-4 flex items-center justify-between gap-3 text-sm">
          <p className="flex items-center gap-2 text-muted-foreground">
            <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
            Não foi possível carregar a situação do cadastro.
          </p>
          <Button size="sm" variant="outline" onClick={() => statusQuery.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : status ? (
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-6 text-muted-foreground">{description}</p>
          {canManage && (
            <div className="flex shrink-0 flex-wrap gap-2">
              {status.status === "submitted" && (
                <Button
                  size="sm"
                  onClick={() => setReviewOpen(true)}
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Revisar cadastro
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setLinkOpen(true)}
                leftIcon={<Link2 className="h-4 w-4" />}
              >
                {status.status === "none" ? "Enviar link" : "Novo link"}
              </Button>
            </div>
          )}
        </div>
      ) : null}

      <RegistrationLinkModal
        patient={linkOpen ? patient : null}
        onClose={() => setLinkOpen(false)}
      />
      {reviewOpen && status?.submission && (
        <RegistrationReviewModal
          patientId={patient.id}
          onClose={() => setReviewOpen(false)}
        />
      )}
    </section>
  );
}

function RegistrationReviewModal({
  patientId,
  onClose,
}: {
  patientId: number;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const reviewQuery = useRegistrationReview(patientId, true);
  const decide = useReviewRegistration(patientId);
  const review = reviewQuery.data;
  const changedCount = review?.fields.filter((field) => field.changed).length ?? 0;

  const submit = async (decision: "apply" | "discard") => {
    if (!review) return;
    if (decision === "discard") {
      const ok = await confirm({
        title: "Descartar o que o paciente enviou?",
        description:
          "Os dados enviados são apagados e o cadastro continua como está. Você pode gerar um novo link depois.",
        confirmLabel: "Descartar envio",
        tone: "danger",
      });
      if (!ok) return;
    }
    decide.mutate(
      { submissionId: review.id, decision },
      {
        onSuccess: () => {
          toast.success(
            decision === "apply"
              ? "Cadastro atualizado com os dados do paciente."
              : "Envio descartado.",
          );
          onClose();
        },
        onError: (error) =>
          toast.error(
            registrationErrorMessage(error, "Não foi possível concluir a revisão."),
          ),
      },
    );
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Revisar cadastro enviado"
      description="Confira o que o paciente preencheu. Ao aplicar, os campos preenchidos substituem os atuais."
      className="max-w-2xl"
    >
      {reviewQuery.isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <SkeletonText />
          <SkeletonText />
          <SkeletonText className="w-2/3" />
        </div>
      ) : reviewQuery.isError || !review ? (
        <p role="alert" className="flex items-center gap-2 text-sm">
          <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
          {registrationErrorMessage(
            reviewQuery.error,
            "Não foi possível abrir o cadastro enviado.",
          )}
        </p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Enviado em {formatDateTime(review.submitted_at)}</span>
            <span className="flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Consentimento LGPD aceito em {formatDateTime(review.consent_accepted_at)}
            </span>
            <span>
              {changedCount === 1
                ? "1 campo muda"
                : `${changedCount} campos mudam`}
            </span>
          </div>

          <dl className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {review.fields.map((field) => (
              <div
                key={field.key}
                className={`grid gap-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-4 ${
                  field.changed ? "bg-primary/5" : ""
                }`}
              >
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:pt-0.5">
                  {field.label}
                </dt>
                <dd className="min-w-0 break-words">
                  <span className="font-medium text-foreground">{field.submitted}</span>
                  {field.changed && (
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {field.current ? (
                        <>
                          Atual: <span className="line-through">{field.current}</span>
                        </>
                      ) : (
                        "Campo vazio hoje"
                      )}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              onClick={() => submit("discard")}
              disabled={decide.isPending}
            >
              Descartar envio
            </Button>
            <Button
              onClick={() => submit("apply")}
              isLoading={decide.isPending && decide.variables?.decision === "apply"}
              leftIcon={<UserRoundCheck className="h-4 w-4" />}
            >
              Aplicar ao cadastro
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
