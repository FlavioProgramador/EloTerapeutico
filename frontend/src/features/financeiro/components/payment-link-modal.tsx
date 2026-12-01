"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Copy, CreditCard, Mail, MessageCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { FinancialTransaction } from "@/types";

import { QUERY_KEYS } from "@/constants";

import {
  checkOnlinePayment,
  checkoutUrlFor,
  useIssuePaymentLink,
  useSyncOnlinePayment,
  type PaymentLinkResult,
} from "../hooks/use-online-payments";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const AUTO_CHECK_EVERY_MS = 6_000;
const AUTO_CHECK_LIMIT_MS = 15 * 60_000;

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
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [opening, setOpening] = useState(false);
  const started = useRef(false);
  const { mutateAsync: issueLink } = issue;

  // Usa a promessa, e não o callback do mutate: no StrictMode o efeito monta duas vezes e o observer
  // da mutação perde a resposta, deixando o modal carregando para sempre.
  const generate = useCallback(() => {
    setFailed(false);
    issueLink(transaction.id).then(setResult, () => setFailed(true));
  }, [issueLink, transaction.id]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    generate();
  }, [generate]);

  // Com o link na tela, confere sozinho a cada poucos segundos (por até 15 min):
  // quando o paciente paga, a lista atualiza e o modal fecha.
  const queryClient = useQueryClient();
  const [paid, setPaid] = useState(false);
  useEffect(() => {
    if (!result || paid) return;
    const startedAt = Date.now();
    let busy = false;
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt > AUTO_CHECK_LIMIT_MS) return window.clearInterval(timer);
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        if ((await checkOnlinePayment(transaction.id)) === "paid") {
          window.clearInterval(timer);
          setPaid(true);
          queryClient.invalidateQueries({ queryKey: QUERY_KEYS.transactions });
          queryClient.invalidateQueries({ queryKey: ["financeiro"] });
        }
      } catch {
        // Falha temporária: tenta de novo na próxima volta.
      } finally {
        busy = false;
      }
    }, AUTO_CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [result, paid, transaction.id, queryClient]);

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

  async function chargeNow() {
    if (!result) return;
    // A aba abre já no clique: depois da resposta o navegador bloquearia o pop-up.
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      toast.error("O navegador bloqueou a nova aba. Libere os pop-ups deste site ou copie o link.");
      return;
    }
    tab.opener = null;
    setOpening(true);
    try {
      tab.location.replace(await checkoutUrlFor(result.link));
    } catch {
      tab.close();
      toast.error("Não foi possível abrir o pagamento agora. Tente de novo em instantes.");
    } finally {
      setOpening(false);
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
      {paid ? (
        <div className="grid gap-4">
          <div role="status" className="rounded-xl bg-success-soft px-3.5 py-3 text-sm text-success">
            <p className="inline-flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Pagamento recebido
            </p>
            <p className="mt-1 text-[13px] opacity-90">O Mercado Pago aprovou e a cobrança já está como paga.</p>
          </div>
          <Button onClick={onClose}>Fechar</Button>
        </div>
      ) : !result && !failed ? (
        <div className="grid gap-2" aria-busy="true" aria-label="Gerando o link">
          <div className="h-11 animate-pulse rounded-xl bg-muted" />
          <div className="h-9 w-2/3 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : !result ? (
        <div className="grid gap-3">
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            Não foi possível gerar o link. Confira se o Mercado Pago está conectado e se a cobrança tem valor em aberto.
          </p>
          <Button variant="outline" onClick={generate}>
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
            <button
              type="button"
              onClick={() => void chargeNow()}
              disabled={opening}
              aria-describedby="charge-now-hint"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium hover:bg-secondary disabled:opacity-60"
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> {opening ? "Abrindo…" : "Cobrar agora"}
            </button>
          </div>
          <p id="charge-now-hint" className="text-xs text-muted-foreground">
            Com o paciente aí, “Cobrar agora” abre a tela do Mercado Pago em outra aba para ele pagar neste aparelho.
          </p>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground" aria-live="polite">Aguardando o pagamento. Esta tela atualiza sozinha.</p>
            <Button size="sm" variant="ghost" onClick={check} isLoading={sync.isPending} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
              Conferir pagamento
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
