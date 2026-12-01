"use client";

import { useRef, useState } from "react";
import { Copy, Download, ExternalLink, FileUp, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { Field } from "@/features/settings/components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "@/features/settings/field-errors";
import { useInvoiceActions } from "@/features/settings/fiscal";
import { isSafeLink, type InvoiceCharge } from "@/features/settings/fiscal-rules";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { formatBRL } from "@/lib/money";
import { todayISO } from "@/lib/utils";

const MAX_PDF = 5 * 1024 * 1024;

const brDate = (iso: string) => iso.split("-").reverse().join("/");

/** Dados prontos para copiar no portal e, depois, o número da nota. */
export function InvoiceModal({
  charge,
  description,
  enabled,
  canManage,
  money,
  onClose,
}: {
  charge: InvoiceCharge;
  description: string;
  enabled: boolean;
  canManage: boolean;
  money: (value: string) => string;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const { record, attach, undo, file } = useInvoiceActions();
  const note = charge.document?.kind === "nfse" ? charge.document : null;
  const receipt = charge.document?.kind === "receita_saude";
  const [number, setNumber] = useState(note?.number ?? "");
  const [issuedOn, setIssuedOn] = useState(note?.issued_on ?? todayISO());
  const [link, setLink] = useState(note?.link ?? "");
  const [pdf, setPdf] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const input = useRef<HTMLInputElement>(null);
  const editable = canManage && !receipt && (note !== null || (enabled && !charge.refunded));

  function choose(selected: File | undefined) {
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".pdf")) return setErrors({ file: "Envie a nota em PDF." });
    if (selected.size > MAX_PDF) return setErrors({ file: "O PDF deve ter até 5 MB." });
    setErrors({});
    setPdf(selected);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const local: FieldErrors = {};
    if (!number.trim()) local.number = "Informe o número da nota.";
    if (!issuedOn) local.issued_on = "Informe a data.";
    if (link.trim() && !isSafeLink(link.trim())) local.link = "Use um link que comece com https://.";
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await record.mutateAsync({ id: charge.id, number: number.trim(), issued_on: issuedOn, link: link.trim() });
      if (pdf) await attach.mutateAsync({ id: charge.id, file: pdf });
      toast.success("Nota registrada.");
      onClose();
    } catch (error) {
      const fields = fieldErrorsFrom(error);
      setErrors(fields);
      // O registro pode ter sido salvo e só o arquivo recusado: a mensagem fica no campo.
      toast.error(fields.file ? "A nota foi registrada, mas o PDF não." : (fields.detail ?? getPublicErrorMessage(error, "Não foi possível registrar a nota.")));
    }
  }

  async function remove() {
    const ok = await confirm({
      title: receipt ? "Desfazer o recibo?" : "Desfazer o registro da nota?",
      description: receipt
        ? "A cobrança volta ao arquivo do Carnê-Leão. O recibo já emitido na Receita não muda."
        : "A cobrança volta para Sem documento. A nota no portal não é cancelada.",
      confirmLabel: "Desfazer",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await undo.mutateAsync(charge.id);
      toast.success("Registro desfeito.");
      onClose();
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível desfazer."));
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={note ? `Nota ${note.number}` : receipt ? "Recibo do Receita Saúde" : "Registrar nota"} description={`${money(charge.amount)} recebidos em ${brDate(charge.paid_on)}`} className="max-w-lg">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 text-sm">
        {charge.refunded ? (
          <p className="rounded-xl bg-danger-soft px-4 py-3 text-danger">
            A cobrança foi estornada. {receipt ? "Corrija o recibo no Carnê-Leão" : "Cancele a nota no portal"} e depois desfaça o registro.
          </p>
        ) : charge.document?.outdated ? (
          <p className="rounded-xl bg-warning-soft px-4 py-3 text-warning">
            O documento é de {money(charge.document.amount)} e a cobrança agora é de {money(charge.amount)}.
            {note ? " Salvar de novo atualiza o valor." : ""}
          </p>
        ) : null}

        {canManage && !receipt ? (
          <div className="rounded-xl border border-border">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
              <p className="font-medium">Para copiar no portal</p>
              <a
                href="https://www.nfse.gov.br/EmissorNacional"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                Abrir portal <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </div>
            <dl className="divide-y divide-border">
              <CopyRow label="Quem pagou" value={charge.payer_name} />
              <CopyRow label="CPF" value={charge.payer_cpf} missing="Sem CPF no cadastro" />
              <CopyRow label="Valor" value={formatBRL(charge.amount).replace(/^R\$\s?/, "")} shown={money(charge.amount)} />
              <CopyRow label="Serviço" value={description || charge.title} />
            </dl>
          </div>
        ) : null}

        {receipt ? (
          <p className="text-muted-foreground">
            Marcado como importado no Carnê-Leão em {brDate(charge.document?.issued_on ?? "")}. Uma cobrança tem um documento só.
          </p>
        ) : null}

        {!editable && note ? (
          <p className="text-muted-foreground">
            Nota {note.number}, emitida em {brDate(note.issued_on)}.
          </p>
        ) : null}

        {canManage && !enabled && !note && !receipt ? (
          <p className="rounded-xl bg-info-soft px-4 py-3 text-info">
            Ative a nota fiscal em{" "}
            <Link href="/dashboard/configuracoes?tab=nota-fiscal" className="font-medium underline">
              Configurações
            </Link>{" "}
            para registrar.
          </p>
        ) : null}

        {editable ? (
          <form id="invoice-form" onSubmit={(event) => void save(event)} className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field label="Número da nota" required error={errors.number}>
              {(props) => <input {...props} maxLength={50} className={fieldControlClass} value={number} onChange={(e) => setNumber(e.target.value)} />}
            </Field>
            <Field label="Emitida em" required error={errors.issued_on}>
              {(props) => <input {...props} type="date" max={todayISO()} className={fieldControlClass} value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />}
            </Field>
            <Field label="Link" optional error={errors.link} className="sm:col-span-2">
              {(props) => <input {...props} type="url" maxLength={500} placeholder="https://" className={fieldControlClass} value={link} onChange={(e) => setLink(e.target.value)} />}
            </Field>
            <Field label="PDF" optional error={errors.file} hint="Até 5 MB." className="sm:col-span-2">
              {(props) => (
                <div className="flex flex-wrap items-center gap-2">
                  <input {...props} ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} onChange={(e) => choose(e.target.files?.[0])} />
                  <Button type="button" size="sm" variant="outline" leftIcon={<FileUp className="size-4" />} onClick={() => input.current?.click()}>
                    {note?.has_file || pdf ? "Trocar PDF" : "Escolher PDF"}
                  </Button>
                  {pdf ? <span className="min-w-0 truncate text-xs text-muted-foreground">{pdf.name}</span> : null}
                </div>
              )}
            </Field>
          </form>
        ) : null}

        {note && (note.has_file || isSafeLink(note.link)) ? (
          <div className="flex flex-wrap gap-2">
            {note.has_file ? (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Download className="size-4" />}
                isLoading={file.isPending}
                onClick={() => file.mutate(charge.id, { onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível baixar o PDF.")) })}
              >
                Baixar PDF
              </Button>
            ) : null}
            {isSafeLink(note.link) ? (
              <a href={note.link} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-medium hover:bg-secondary">
                Abrir nota <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {receipt || (note && canManage) ? (
            <Button variant="ghost" size="sm" leftIcon={<Trash2 className="size-4" />} isLoading={undo.isPending} onClick={() => void remove()}>
              Desfazer registro
            </Button>
          ) : (
            <span />
          )}
          {editable ? (
            <Button type="submit" form="invoice-form" isLoading={record.isPending || attach.isPending}>
              {note ? "Salvar" : "Registrar nota"}
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Fechar
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function CopyRow({ label, value, shown, missing }: { label: string; value: string; shown?: string; missing?: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label}: copiado.`);
    } catch {
      toast.error("O navegador não deixou copiar.");
    }
  }
  return (
    <div className="flex items-center gap-3 px-4 py-2">
      <dt className="w-24 shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 truncate">{value ? (shown ?? value) : <span className="text-warning">{missing ?? "Não informado"}</span>}</dd>
      {value ? (
        <button
          type="button"
          aria-label={`Copiar ${label.toLowerCase()}`}
          onClick={() => void copy()}
          className="grid size-9 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Copy className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
