"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, Loader2, Lock, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

import { rememberPayment } from "./payment-return";

export type PaymentState = "open" | "processing" | "rejected" | "paid" | "cancelled";

export interface PublicPayment {
  title: string;
  amount: string;
  due_date: string | null;
  state: PaymentState;
  patient_first_name: string;
  can_pay: boolean;
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long" });

const RESULT: Record<Exclude<PaymentState, "open">, { title: string; text: string; tone: string; Icon: typeof CheckCircle2 }> = {
  paid: {
    title: "Pagamento confirmado",
    text: "Recebemos o seu pagamento. Obrigado! Você pode fechar esta página.",
    tone: "bg-success-soft text-success",
    Icon: CheckCircle2,
  },
  processing: {
    title: "Pagamento em processamento",
    text: "O Mercado Pago ainda está confirmando. Assim que for aprovado, a clínica recebe o aviso. Não precisa pagar de novo.",
    tone: "bg-info-soft text-info",
    Icon: Clock3,
  },
  rejected: {
    title: "O pagamento não foi aprovado",
    text: "Nada foi cobrado. Você pode tentar de novo com outro cartão ou pelo Pix.",
    tone: "bg-warning-soft text-warning",
    Icon: AlertTriangle,
  },
  cancelled: {
    title: "Esta cobrança não está mais em aberto",
    text: "Se tiver dúvidas, fale com a clínica.",
    tone: "bg-secondary text-foreground",
    Icon: XCircle,
  },
};

/** Página do link de pagamento: valor, botão do Mercado Pago e o resultado na volta. */
export function OnlinePayment({ token, apiUrl, payment: initial }: { token: string; apiUrl: string; payment: PublicPayment }) {
  const [payment, setPayment] = useState(initial);
  const [redirecting, setRedirecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const checkedReturn = useRef(false);
  const base = `${apiUrl}public/communications/actions/${encodeURIComponent(token)}`;

  const [returned, setReturned] = useState(false);

  async function refresh({ silent = false }: { silent?: boolean } = {}) {
    if (!silent) setChecking(true);
    try {
      const response = await fetch(`${base}/payment-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await response.json();
      if (response.ok && data.payment) setPayment(data.payment as PublicPayment);
    } catch {
      // Mantém o estado atual; a clínica também recebe o aviso pelo webhook.
    } finally {
      setChecking(false);
    }
  }

  // Na volta do Mercado Pago, confere o pagamento no servidor (nunca pelos parâmetros da URL).
  useEffect(() => {
    if (checkedReturn.current) return;
    checkedReturn.current = true;
    if (!new URLSearchParams(window.location.search).has("retorno")) return;
    // A URL só existe no navegador; marcar aqui é o caminho mais simples.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturned(true);
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enquanto o pagamento não se resolve (voltou do checkout ou está em processamento),
  // confere sozinho a cada poucos segundos, por até 10 minutos.
  const waiting = payment.state === "processing" || (returned && payment.state === "open");
  useEffect(() => {
    if (!waiting) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > 10 * 60_000) return window.clearInterval(timer);
      if (document.visibilityState === "visible") void refresh({ silent: true });
    }, 8_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  async function pay() {
    setRedirecting(true);
    setError("");
    try {
      const response = await fetch(`${base}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await response.json();
      if (!response.ok || !data.checkout_url) throw new Error(data.message || "");
      rememberPayment(token, () => window.sessionStorage);
      // Sempre o init_point devolvido pelo servidor.
      window.location.assign(data.checkout_url as string);
    } catch (err) {
      setRedirecting(false);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Não foi possível abrir o pagamento agora. Tente de novo em instantes.",
      );
    }
  }

  const result = payment.state !== "open" ? RESULT[payment.state] : null;
  const showPay = payment.can_pay && (payment.state === "open" || payment.state === "rejected");

  return (
    <div className="mt-6 grid gap-5 text-center">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          {payment.patient_first_name ? `Olá, ${payment.patient_first_name}` : "Pagamento"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{payment.title}</p>
      </div>

      <div className="rounded-2xl border border-border bg-secondary/40 px-5 py-4">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">
          {payment.state === "paid" ? "Valor pago" : "Valor a pagar"}
        </p>
        <p className="mt-1 text-3xl font-semibold tabular-nums">{money.format(Number(payment.amount))}</p>
        {payment.due_date && payment.state !== "paid" ? (
          <p className="mt-1 text-xs text-muted-foreground">Vencimento em {dateFormat.format(new Date(`${payment.due_date}T12:00:00`))}</p>
        ) : null}
      </div>

      {checking ? (
        <p className="inline-flex items-center justify-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Conferindo o pagamento...
        </p>
      ) : result ? (
        <div className={cn("rounded-2xl px-4 py-3.5 text-left", result.tone)} role="status">
          <p className="inline-flex items-center gap-2 font-medium">
            <result.Icon className="h-4 w-4" aria-hidden="true" /> {result.title}
          </p>
          <p className="mt-1 text-[13px] opacity-90">{result.text}</p>
        </div>
      ) : null}

      {showPay && (
        <div className="grid gap-2">
          <button
            type="button"
            data-mp-checkout-cta="checkout-pro"
            onClick={() => void pay()}
            disabled={redirecting}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
          >
            {redirecting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {redirecting ? "Abrindo o Mercado Pago..." : "Pagar com Mercado Pago"}
          </button>
          <p className="inline-flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="h-3 w-3" aria-hidden="true" /> Pix ou cartão, no ambiente seguro do Mercado Pago.
          </p>
        </div>
      )}

      {waiting && !checking && (
        <p className="inline-flex items-center justify-center gap-2 text-xs text-muted-foreground" aria-live="polite">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Esta página atualiza sozinha quando o pagamento for confirmado.
        </p>
      )}

      {!payment.can_pay && payment.state === "open" && (
        <p className="text-sm text-muted-foreground">O pagamento online não está disponível agora. Fale com a clínica.</p>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
