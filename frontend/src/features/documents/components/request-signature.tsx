"use client";

import { useState } from "react";
import { CheckCircle2, Clock3, Copy, Mail, PenLine, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { cn, extractApiError } from "@/lib/utils";

import { useCancelSignature, useRequestSignature } from "../hooks/use-documents";
import { signatureLabel } from "../signature-rules";
import type { DocumentSignature, GeneratedDocument, SignatureStatus, SignerRole } from "../types";

const SIGNERS: Array<{ value: SignerRole; label: string; hint: string }> = [
  { value: "patient", label: "Paciente", hint: "Com 18 anos ou mais" },
  { value: "guardian", label: "Responsável legal", hint: "Obrigatório para menor de idade" },
];

/** Botão e diálogo do pedido de assinatura eletrônica. */
export function RequestSignature({ document }: { document: GeneratedDocument }) {
  const pending = document.signature?.status === "pending";
  const [open, setOpen] = useState(false);
  const [signer, setSigner] = useState<SignerRole>(document.signature?.signer_role ?? "patient");
  const [error, setError] = useState("");
  const request = useRequestSignature();
  const cancel = useCancelSignature();
  const confirm = useConfirm();

  const send = async (byEmail: boolean) => {
    setError("");
    try {
      await request.mutateAsync({ publicId: document.public_id, signer, send_email: byEmail });
      setOpen(false);
    } catch (failure) {
      setError(extractApiError(failure));
    }
  };

  const cancelRequest = async () => {
    setOpen(false);
    if (
      await confirm({
        title: "Cancelar o pedido de assinatura?",
        description: `O link enviado para “${document.title}” deixa de funcionar.`,
        confirmLabel: "Cancelar pedido",
        cancelLabel: "Manter",
        tone: "danger",
      })
    ) {
      cancel.mutate(document.public_id);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label={`Pedir assinatura de ${document.title}`}
        data-hint="Pedir assinatura"
        aria-haspopup="dialog"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
        className="rounded-md p-2 text-primary transition hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <PenLine className="h-4 w-4" />
      </button>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={pending ? "Pedido de assinatura em aberto" : "Pedir assinatura"}
        description={`“${document.title}”, de ${document.patient_name}`}
      >
        <div className="grid gap-5 text-sm">
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-medium">Quem vai assinar?</legend>
            {SIGNERS.map((option) => (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition",
                  signer === option.value ? "border-primary bg-primary/5" : "border-border hover:bg-secondary",
                )}
              >
                <input
                  type="radio"
                  name={`signer-${document.public_id}`}
                  value={option.value}
                  checked={signer === option.value}
                  onChange={() => setSigner(option.value)}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span>
                  <span className="block font-medium">{option.label}</span>
                  <span className="block text-xs text-muted-foreground">{option.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            A pessoa lê o documento, informa nome e CPF, desenha a assinatura (ou usa o nome em letra cursiva) e confirma com um código enviado ao e-mail do cadastro. É uma
            assinatura eletrônica simples, sem certificado digital. O link vale 15 dias.
          </p>
          {error ? (
            <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            {pending ? (
              <Button variant="ghost" className="mr-auto text-danger" onClick={() => void cancelRequest()}>
                Cancelar pedido
              </Button>
            ) : null}
            <Button
              variant="outline"
              leftIcon={<Copy className="h-4 w-4" />}
              disabled={request.isPending}
              onClick={() => void send(false)}
            >
              Copiar link
            </Button>
            <Button leftIcon={<Mail className="h-4 w-4" />} isLoading={request.isPending} onClick={() => void send(true)}>
              {pending ? "Reenviar por e-mail" : "Enviar por e-mail"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

const LOOK: Record<SignatureStatus, { Icon: typeof Clock3; tone: string }> = {
  pending: { Icon: Clock3, tone: "text-warning" },
  expired: { Icon: Clock3, tone: "text-muted-foreground" },
  signed: { Icon: CheckCircle2, tone: "text-success" },
  declined: { Icon: XCircle, tone: "text-danger" },
};

/** Situação da assinatura na lista de documentos emitidos. */
export function SignatureState({ signature }: { signature: DocumentSignature }) {
  const { Icon, tone } = LOOK[signature.status];
  const { text, detail } = signatureLabel(signature);
  return (
    <span className="block [&:not(:first-child)]:mt-1.5">
      <span className={cn("inline-flex items-center gap-1.5", tone)}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {text}
      </span>
      {detail ? <span className="mt-0.5 block max-w-56 text-[11px] text-muted-foreground">{detail}</span> : null}
    </span>
  );
}
