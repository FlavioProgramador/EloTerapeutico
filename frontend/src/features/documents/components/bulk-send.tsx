"use client";

import { Clock3, Mail, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useGeneratedDocuments, useSendGeneratedBatch } from "../hooks/use-documents";
import type { GeneratedDocument } from "../types";

/** O servidor aceita até 50 por envio. */
export const BATCH_LIMIT = 50;

/** Pode ir ao paciente: PDF pronto e paciente vinculado (o e-mail o servidor confere). */
export function isSendable(document: GeneratedDocument) {
  return document.status === "completed" && Boolean(document.patient);
}

/**
 * Aviso dos links que venceram sem o paciente baixar, com reenvio de uma vez.
 * Some quando não há nenhum; reenviar gera um link novo e tira o documento do aviso.
 */
export function ExpiredLinksNotice({ onShow }: { onShow: () => void }) {
  const expired = useGeneratedDocuments({ delivery: "expired", page_size: BATCH_LIMIT });
  const send = useSendGeneratedBatch();
  const count = expired.data?.count ?? 0;
  if (!count) return null;

  const ids = (expired.data?.results ?? []).map((document) => document.public_id);
  const title =
    count === 1
      ? "1 documento com link vencido sem download"
      : `${count} documentos com link vencido sem download`;

  return (
    <section
      aria-labelledby="expired-links-title"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/25 bg-warning-soft/50 px-[18px] py-3"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-card text-warning">
          <Clock3 className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 id="expired-links-title" className="text-sm font-medium text-foreground">
            {title}
          </h2>
          <p className="text-[13px] text-muted-foreground">
            O paciente não baixou a tempo. Reenviar manda um link novo por e-mail, válido por mais 72 horas.
          </p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="ghost" onClick={onShow}>
          Ver quais
        </Button>
        <Button
          size="sm"
          leftIcon={<Mail className="size-3.5" />}
          isLoading={send.isPending}
          onClick={() => send.mutate(ids)}
        >
          {count > ids.length ? `Reenviar ${ids.length}` : count === 1 ? "Reenviar" : "Reenviar a todos"}
        </Button>
      </div>
    </section>
  );
}

/** Barra da seleção em Emitidos: manda cada documento ao seu paciente. */
export function BulkSendBar({
  selected,
  onClear,
}: {
  selected: string[];
  onClear: () => void;
}) {
  const send = useSendGeneratedBatch();
  if (!selected.length) return null;
  const label = selected.length === 1 ? "1 selecionado" : `${selected.length} selecionados`;

  return (
    <div
      role="region"
      aria-label="Documentos selecionados"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-[18px] py-2.5"
    >
      <p className="text-sm text-foreground">
        <strong className="font-medium">{label}</strong>
        <span className="text-muted-foreground"> · cada paciente recebe o link do seu documento por e-mail</span>
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" leftIcon={<X className="size-3.5" />} onClick={onClear}>
          Limpar seleção
        </Button>
        <Button
          size="sm"
          leftIcon={<Mail className="size-3.5" />}
          isLoading={send.isPending}
          onClick={() => send.mutate(selected, { onSuccess: onClear })}
        >
          Enviar por e-mail
        </Button>
      </div>
    </div>
  );
}
