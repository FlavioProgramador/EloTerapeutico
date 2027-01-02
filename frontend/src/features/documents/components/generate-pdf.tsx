"use client";

import { useState } from "react";
import { FileCheck2, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

import { useMySignature } from "../hooks/use-my-signature";
import { asksAboutSignature } from "../signature-rules";
import type { GeneratedDocument } from "../types";
import { IncludeSignature } from "./include-signature";

/** Gera o PDF de um rascunho. Só pergunta algo a quem pode incluir a própria assinatura. */
export function GeneratePdf({
  document,
  pending,
  onGenerate,
}: {
  document: GeneratedDocument;
  pending: boolean;
  onGenerate: (includeSignature: boolean) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [include, setInclude] = useState(false);
  const { allowed, loading, query } = useMySignature();
  const asks = allowed && asksAboutSignature(document, query.data);

  const generate = async (includeSignature: boolean) => {
    try {
      await onGenerate(includeSignature);
      setOpen(false);
    } catch {
      // A lista já avisa o erro; o diálogo continua aberto para tentar de novo.
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={pending}
        aria-haspopup={asks ? "dialog" : undefined}
        onClick={() => {
          if (!asks) return void generate(false);
          setInclude(false);
          setOpen(true);
        }}
        className="rounded-md p-2 text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60"
        aria-label={`Gerar PDF de ${document.title}`}
        data-hint="Gerar PDF"
      >
        <RefreshCw className="h-4 w-4" />
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Gerar PDF" description={`“${document.title}”, de ${document.patient_name}`}>
        <div className="grid gap-4">
          <IncludeSignature checked={include} onChange={setInclude} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" disabled={pending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" isLoading={pending} disabled={loading} leftIcon={<FileCheck2 className="h-4 w-4" />} onClick={() => void generate(include)}>
              Gerar PDF
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
