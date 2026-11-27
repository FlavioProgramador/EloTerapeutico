"use client";

import {
  AlertCircle,
  Check,
  Copy,
  Link2,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { SkeletonText } from "@/components/ui/skeleton";

import {
  registrationErrorMessage,
  useCreateRegistrationLink,
  useRegistrationStatus,
  useSendRegistrationEmail,
} from "../hooks/use-patient-registration";
import type {
  IssuedRegistrationLink,
  RegistrationLinkPatient,
} from "../types/registration.types";

interface Props {
  patient: RegistrationLinkPatient | null;
  onClose: () => void;
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "";
}

function whatsappNumber(patient: RegistrationLinkPatient) {
  const digits = (patient.whatsapp || patient.phone || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.startsWith("55") ? digits : `55${digits}`;
}

function tokenFromPath(path: string) {
  return path.split("#token=")[1] ?? "";
}

export function RegistrationLinkModal({ patient, onClose }: Props) {
  if (!patient) return null;
  return <RegistrationLinkContent key={patient.id} patient={patient} onClose={onClose} />;
}

function RegistrationLinkContent({
  patient,
  onClose,
}: {
  patient: RegistrationLinkPatient;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const statusQuery = useRegistrationStatus(patient.id);
  const create = useCreateRegistrationLink(patient.id);
  const sendEmail = useSendRegistrationEmail(patient.id);
  const [issued, setIssued] = useState<IssuedRegistrationLink | null>(null);
  const [copied, setCopied] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const autoIssued = useRef(false);

  const status = statusQuery.data;
  const url = issued
    ? new URL(issued.path, window.location.origin).toString()
    : "";

  const generate = () => {
    setCopied(false);
    setEmailSent(false);
    create.mutate(undefined, {
      onSuccess: (data) => setIssued(data),
    });
  };

  // Sem link ativo e sem cadastro aguardando revisão: gera direto ao abrir.
  useEffect(() => {
    if (autoIssued.current || !status) return;
    const hasActive = Boolean(status.invite?.active);
    if (!hasActive && status.status !== "submitted") {
      autoIssued.current = true;
      generate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const regenerate = async () => {
    const ok = await confirm({
      title: "Gerar um novo link?",
      description:
        "O link enviado antes deixa de funcionar. Envie o novo link ao paciente.",
      confirmLabel: "Gerar novo link",
    });
    if (ok) generate();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link copiado.");
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  };

  const phone = whatsappNumber(patient);
  const openWhatsapp = () => {
    if (!issued || !phone) return;
    const text = [
      `Olá, ${firstName(patient.name)}! Para agilizar seu atendimento, complete seu cadastro neste link seguro:`,
      url,
      `O link é pessoal, vale até ${formatDate(issued.expires_at)} e só pode ser usado uma vez.`,
    ].join("\n\n");
    window.open(
      `https://wa.me/${phone}?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const emailLink = () => {
    if (!issued) return;
    sendEmail.mutate(tokenFromPath(issued.path), {
      onSuccess: () => {
        setEmailSent(true);
        toast.success("E-mail enviado para a fila de Comunicações.");
      },
      onError: (error) =>
        toast.error(
          registrationErrorMessage(error, "Não foi possível enviar o e-mail."),
        ),
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Link de cadastro"
      description={`${patient.name} preenche os próprios dados por um link seguro. Você revisa antes de aplicar ao cadastro.`}
    >
      <div className="space-y-5">
        {statusQuery.isLoading || (create.isPending && !issued) ? (
          <div className="space-y-3" aria-busy="true" aria-live="polite">
            <SkeletonText className="h-11 rounded-full" />
            <SkeletonText className="w-2/3" />
            <span className="sr-only">Preparando o link…</span>
          </div>
        ) : statusQuery.isError ? (
          <ErrorBox
            message="Não foi possível consultar a situação do cadastro."
            onRetry={() => statusQuery.refetch()}
          />
        ) : create.isError && !issued ? (
          <ErrorBox
            message={registrationErrorMessage(
              create.error,
              "Não foi possível gerar o link agora.",
            )}
            onRetry={generate}
          />
        ) : issued ? (
          <>
            <div>
              <label
                htmlFor="registration-link-url"
                className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                Link do paciente
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="registration-link-url"
                  readOnly
                  value={url}
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-11 min-w-0 flex-1 rounded-full border border-border bg-background px-4 font-mono text-xs text-foreground"
                />
                <Button
                  onClick={copy}
                  leftIcon={
                    copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />
                  }
                >
                  {copied ? "Copiado" : "Copiar"}
                </Button>
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Válido até {formatDateTime(issued.expires_at)} · uso único
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                onClick={openWhatsapp}
                disabled={!phone}
                leftIcon={<MessageCircle className="h-4 w-4" />}
                title={phone ? undefined : "Paciente sem telefone cadastrado"}
              >
                Enviar por WhatsApp
              </Button>
              <Button
                variant="outline"
                onClick={emailLink}
                disabled={!patient.email || emailSent}
                isLoading={sendEmail.isPending}
                leftIcon={<Mail className="h-4 w-4" />}
                title={patient.email ? undefined : "Paciente sem e-mail cadastrado"}
              >
                {emailSent ? "E-mail enviado" : "Enviar por e-mail"}
              </Button>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              O WhatsApp abre com a mensagem pronta; o envio é feito por você.
              {patient.email
                ? " O e-mail sai pelo canal configurado em Comunicações."
                : " Para enviar por e-mail, cadastre o e-mail do paciente."}
            </p>
          </>
        ) : (
          <ExistingLinkState status={status} />
        )}

        {!statusQuery.isLoading && !statusQuery.isError && (
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="ghost" onClick={onClose}>
              Fechar
            </Button>
            {(issued || status?.invite) && (
              <Button
                variant={issued ? "ghost" : "primary"}
                onClick={issued ? regenerate : generate}
                isLoading={create.isPending && Boolean(issued)}
                leftIcon={<RefreshCw className="h-4 w-4" />}
              >
                Gerar novo link
              </Button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function ExistingLinkState({
  status,
}: {
  status: ReturnType<typeof useRegistrationStatus>["data"];
}) {
  if (!status) return null;
  if (status.status === "submitted") {
    return (
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm text-foreground">
        <p className="font-semibold">O paciente já enviou o cadastro.</p>
        <p className="mt-1 text-muted-foreground">
          As informações aguardam sua revisão na ficha do paciente. Gere um novo
          link só se precisar que ele preencha de novo.
        </p>
      </div>
    );
  }
  return (
    <div className="flex gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm">
      <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <div>
        <p className="font-semibold text-foreground">Há um link ativo para este paciente.</p>
        {status.invite && (
          <p className="mt-1 text-muted-foreground">
            Gerado em {formatDateTime(status.invite.created_at)}, válido até{" "}
            {formatDateTime(status.invite.expires_at)}. Por segurança, o link só
            aparece no momento em que é gerado. Para enviar de novo, gere um novo
            link: o anterior deixa de funcionar.
          </p>
        )}
      </div>
    </div>
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
    >
      <p className="flex items-center gap-2 font-medium text-foreground">
        <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
        {message}
      </p>
      <Button variant="outline" size="sm" className="self-start" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  );
}
