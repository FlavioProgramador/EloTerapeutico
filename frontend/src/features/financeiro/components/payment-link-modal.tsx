"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Mail, MessageCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { FinancialTransaction } from "@/types";

import { useIssuePaymentLink, useSyncOnlinePayment, type PaymentLinkResult } from "../hooks/use-online-payments";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function whatsappHref(phone: string, link: string, amount: string) {
  const digits = phone.replace(/\D/g, "");
  const number = digits.length <= 11 ? `55${digits}` : digits;
  const text = `Olá! Segue o link para pagar ${money.format(Number(amount))} pelo Mercado Pago, com Pix ou cartão: ${link}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/** Gera o link da cobrança ao abrir e oferece WhatsApp, cópia e conferência. */
export function PaymentLinkModal({ transaction, onClose }: { transaction: FinancialTransaction | null; onClose: () => void }) {
  if (!transaction) return null;
  return <PaymentLink key={transaction.id} transaction={transaction} onClose={onClose} />;
}

function PaymentLink({ transaction, onClose }: { transaction: FinancialTransaction; onClose: () => void }) {
  const issue = useIssuePaymentLink();
  const sync = useSyncOnlinePayment();
  const [result, setResult] = useState<PaymentLinkResult | null>(null);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    issue.mutate(transaction.id, { onSuccess: setResult });
  }, [issue, transaction.id]);

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  }

  function check() {
    sync.mutate(transaction.id, {
      onSuccess: (data: { payment_status?: string }) => {
        if (data?.payment_status === "paid") {
          toast.success("Pagamento confirmado. A cobrança já está como paga.");
          onClose();
        } else {
          toast.info("Ainda não há pagamento aprovado para esta cobrança.");
        }
      },
    });
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Link de pagamento"
      description={`${transaction.patient_name ?? "Paciente"} · ${money.format(Number(transaction.amount))}`}
      className="max-w-md"
    >
      {issue.isPending || (!result && !issue.isError) ? (
        <div className="grid gap-2" aria-busy="true" aria-label="Gerando o link">
          <div className="h-11 animate-pulse rounded-xl bg-muted" />
          <div className="h-9 w-2/3 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : issue.isError || !result ? (
        <div className="grid gap-3">
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            Não foi possível gerar o link. Confira se o Mercado Pago está conectado e se a cobrança tem valor em aberto.
          </p>
          <Button variant="outline" onClick={() => issue.mutate(transaction.id, { onSuccess: setResult })}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 text-sm">
          <p className="text-[13px] text-muted-foreground">
            O paciente abre o link, confere o valor e paga no Mercado Pago com Pix ou cartão. A cobrança é baixada sozinha
            quando o pagamento for aprovado. O link vale 30 dias.
          </p>
          {result.email_sent && (
            <p className="inline-flex items-center gap-1.5 text-[13px] text-success">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Também enviado por e-mail.
            </p>
          )}
          <code className="block truncate rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-xs">{result.link}</code>
          <div className="flex flex-wrap gap-2">
            {result.patient_phone ? (
              <a
                href={whatsappHref(result.patient_phone, result.link, result.amount)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-xs font-medium text-background hover:opacity-90"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> Enviar pelo WhatsApp
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium hover:bg-secondary"
            >
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copied ? "Copiado" : "Copiar link"}
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">O paciente disse que já pagou?</p>
            <Button size="sm" variant="ghost" onClick={check} isLoading={sync.isPending} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
              Conferir pagamento
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
