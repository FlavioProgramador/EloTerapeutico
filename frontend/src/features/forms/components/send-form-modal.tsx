"use client";

import { useState } from "react";
import { Check, ChevronRight, ClipboardList, Copy, Link2, Mail, MessageCircle, Search, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { SkeletonText } from "@/components/ui/skeleton";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import {
  type FormChoice,
  type IssuedFormLink,
  type PatientFormSubmission,
  usePatientFormActions,
  usePatientForms,
  whatsappNumber,
} from "../patient-forms";

export interface SendFormPatient {
  id: number;
  name: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
}

const shortDate = (value: string) => new Date(value).toLocaleDateString("pt-BR");

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function SendFormModal({ patient, onClose }: { patient: SendFormPatient | null; onClose: () => void }) {
  if (!patient) return null;
  return <SendFormContent key={patient.id} patient={patient} onClose={onClose} />;
}

/** Um toque escolhe o formulário e já entrega o link pronto para mandar. */
function SendFormContent({ patient, onClose }: { patient: SendFormPatient; onClose: () => void }) {
  const query = usePatientForms(patient.id);
  const { send, link, email, cancel } = usePatientFormActions(patient.id);
  const confirm = useConfirm();
  const [search, setSearch] = useState("");
  const [issued, setIssued] = useState<IssuedFormLink | null>(null);
  const busy = send.isPending || link.isPending;

  async function choose(choice: FormChoice) {
    try {
      setIssued(await send.mutateAsync(choice));
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível gerar o link."));
    }
  }

  async function reopen(submission: PatientFormSubmission) {
    try {
      setIssued(await link.mutateAsync(submission.id));
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível gerar o link."));
      void query.refetch();
    }
  }

  async function cancelPending(submission: PatientFormSubmission) {
    const ok = await confirm({
      title: `Cancelar o envio de ${submission.form_name}?`,
      description: "Os links enviados deixam de funcionar.",
      confirmLabel: "Cancelar envio",
      cancelLabel: "Manter",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await cancel.mutateAsync(submission.id);
      toast.success("Envio cancelado.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível cancelar."));
      void query.refetch();
    }
  }

  const term = normalize(search.trim());
  const matches = (item: { name: string; category: string }) => normalize(`${item.name} ${item.category}`).includes(term);
  const forms = (query.data?.forms ?? []).filter(matches);
  const templates = (query.data?.templates ?? []).filter(matches);
  const total = (query.data?.forms.length ?? 0) + (query.data?.templates.length ?? 0);
  const pending = (query.data?.submissions ?? []).filter((item) => item.status === "draft");

  const option = (item: { id: number; name: string; category: string }, choice: FormChoice, ready: boolean) => (
    <li key={`${ready}-${item.id}`}>
      <button
        type="button"
        disabled={busy}
        onClick={() => void choose(choice)}
        className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary" aria-hidden="true">
          {ready ? <Sparkles className="size-4" /> : <ClipboardList className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{item.name}</span>
          <span className="block text-xs text-muted-foreground">{item.category}</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </button>
    </li>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={issued ? issued.form_name : "Enviar formulário"}
      description={
        issued ? `Link pessoal de ${patient.name}.` : `${patient.name} responde pelo celular, sem precisar de senha.`
      }
    >
      {issued ? (
        <IssuedLink
          patient={patient}
          issued={issued}
          emailing={email.isPending}
          onEmail={() => email.mutateAsync(issued.id)}
          onBack={() => setIssued(null)}
          onClose={onClose}
        />
      ) : query.isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <SkeletonText className="h-11 rounded-xl" />
          <SkeletonText className="h-11 rounded-xl" />
          <span className="sr-only">Carregando formulários…</span>
        </div>
      ) : query.isError || !query.data ? (
        <div role="alert" className="grid gap-3 text-sm">
          <p>{getPublicErrorMessage(query.error, "Não foi possível carregar os formulários.")}</p>
          <Button variant="outline" size="sm" className="justify-self-start" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          {pending.length ? (
            <section aria-labelledby="pending-forms">
              <h3 id="pending-forms" className="text-[13px] font-medium text-muted-foreground">
                Aguardando resposta
              </h3>
              <ul className="mt-1 divide-y divide-border">
                {pending.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block truncate text-sm font-medium">{item.form_name}</span>
                      <span className="text-xs text-muted-foreground">Enviado em {shortDate(item.sent_at)}</span>
                    </span>
                    <Button size="sm" variant="outline" disabled={busy} leftIcon={<Link2 className="size-4" />} onClick={() => void reopen(item)}>
                      Reenviar
                    </Button>
                    <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => void cancelPending(item)}>
                      Cancelar
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {total > 6 ? (
            <label className="relative block">
              <span className="sr-only">Buscar formulário</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                className={cn(fieldControlClass, "pl-9")}
                placeholder="Buscar formulário"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          ) : null}

          <div className="-mx-3 space-y-4">
            {forms.length ? (
              <section aria-labelledby="own-forms">
                <h3 id="own-forms" className="px-3 text-[13px] font-medium text-muted-foreground">
                  Seus formulários
                </h3>
                <ul className="mt-1">{forms.map((item) => option(item, { form: item.id }, false))}</ul>
              </section>
            ) : null}
            {templates.length ? (
              <section aria-labelledby="ready-forms">
                <h3 id="ready-forms" className="px-3 text-[13px] font-medium text-muted-foreground">
                  Modelos prontos
                </h3>
                <ul className="mt-1">{templates.map((item) => option(item, { template: item.id }, true))}</ul>
              </section>
            ) : null}
          </div>
          {total === 0 ? (
            <EmptyState
              icon={<ClipboardList className="size-8" />}
              title="Nenhum formulário ainda"
              description="Crie o primeiro no módulo de Formulários e volte aqui para enviar."
            />
          ) : forms.length + templates.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">Nenhum formulário com esse nome.</p>
          ) : null}
          <Link
            href="/dashboard/formularios"
            className="inline-block rounded text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Criar ou editar formulários
          </Link>
        </div>
      )}
    </Modal>
  );
}

export function IssuedLink({
  patient,
  issued,
  emailing,
  onEmail,
  onBack,
  onClose,
}: {
  patient: SendFormPatient;
  issued: IssuedFormLink;
  emailing: boolean;
  onEmail: () => Promise<unknown>;
  onBack: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const url = new URL(issued.path, window.location.origin).toString();
  const phone = whatsappNumber(patient.whatsapp) ?? whatsappNumber(patient.phone);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  }

  function openWhatsapp() {
    // Sem o nome do formulário: a tela bloqueada do celular mostra a mensagem.
    const text = `Olá, ${patient.name.trim().split(/\s+/)[0]}! Por favor, responda a este formulário antes da nossa sessão:\n\n${url}\n\nO link é pessoal e vale por 7 dias.`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  async function sendEmail() {
    try {
      await onEmail();
      setEmailSent(true);
      toast.success("E-mail na fila de envio.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível enviar o e-mail."));
    }
  }

  return (
    <div className="space-y-5">
      {issued.reused ? (
        <p className="rounded-xl bg-info-soft px-3.5 py-2.5 text-[13px] text-info">
          Este formulário já estava aguardando resposta. Use este novo link; os anteriores também funcionam.
        </p>
      ) : null}
      {issued.automatic_delivery ? (
        <p className="rounded-xl bg-info-soft px-3.5 py-2.5 text-[13px] text-info">
          Uma automação de Comunicações também envia este formulário. Só mande o link se quiser reforçar.
        </p>
      ) : null}
      <div>
        <label htmlFor="form-link" className="text-[13px] font-medium">
          Link do formulário
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="form-link"
            readOnly
            value={url}
            onFocus={(event) => event.currentTarget.select()}
            className={cn(fieldControlClass, "min-w-0 flex-1 font-mono text-xs")}
          />
          <Button onClick={() => void copy()} leftIcon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}>
            {copied ? "Copiado" : "Copiar"}
          </Button>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
          Vale por 7 dias e para de funcionar depois da resposta.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" disabled={!phone} onClick={openWhatsapp} leftIcon={<MessageCircle className="size-4" />}>
          Enviar por WhatsApp
        </Button>
        <Button
          variant="outline"
          disabled={!patient.email || emailSent}
          isLoading={emailing}
          onClick={() => void sendEmail()}
          leftIcon={<Mail className="size-4" />}
        >
          {emailSent ? "E-mail na fila" : "Enviar por e-mail"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {!phone ? "Sem telefone válido no cadastro. " : "O WhatsApp abre com a mensagem pronta e você envia. "}
        {!patient.email ? "Sem e-mail no cadastro. " : ""}
        As respostas chegam na aba Formulários do prontuário.
      </p>
      <div className="flex justify-between gap-2 border-t border-border pt-4">
        <Button variant="ghost" onClick={onBack}>
          Voltar
        </Button>
        <Button onClick={onClose}>Concluir</Button>
      </div>
    </div>
  );
}
