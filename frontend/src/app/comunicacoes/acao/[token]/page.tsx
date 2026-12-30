"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarCheck, CreditCard, Download, FileText, Loader2, ShieldCheck } from "lucide-react";
import {
  AppointmentResponse,
  type AppointmentAction,
  type PublicAppointment,
} from "@/features/communications/public/appointment-response";
import {
  WaitlistOffer,
  type OfferStatus,
  type PublicOffer,
} from "@/features/communications/public/waitlist-offer";
import { OnlinePayment, type PublicPayment } from "@/features/communications/public/online-payment";
import { DocumentSignature, type PublicSignature } from "@/features/communications/public/document-signature";
import { PublicForm, type SubmitProblem } from "@/features/communications/public/public-form";
import type { PublicField } from "@/features/communications/public/public-form-rules";

const API_URL =
  // Pelo BFF, como as demais páginas públicas: o navegador não fala direto com a API.
  "/api/backend/";
type State = {
  status: "loading" | "valid" | "invalid" | "success" | "error";
  purpose?:
    | "confirm_appointment"
    | "cancel_request"
    | "reschedule_request"
    | "form_access"
    | "document_access"
    | "waitlist_offer"
    | "payment"
    | "document_signature";
  clinic_name?: string;
  expires_at?: string;
  message?: string;
  form?: { name: string; description?: string; fields: PublicField[] };
  document?: { name: string };
  appointment?: PublicAppointment;
  offer?: PublicOffer;
  payment?: PublicPayment;
  signature?: PublicSignature;
};
export default function PublicCommunicationActionPage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<State>({ status: "loading" });
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(
      `${API_URL}public/communications/actions/${encodeURIComponent(token)}`,
      { signal: controller.signal, cache: "no-store" },
    )
      .then(async (response) => ({
        ok: response.ok,
        data: await response.json(),
      }))
      .then(({ ok, data }) =>
        setState(
          ok && data.status === "valid"
            ? {
                status: "valid",
                purpose: data.purpose,
                clinic_name: data.clinic_name,
                expires_at: data.expires_at,
                form: data.form,
                document: data.document,
                appointment: data.appointment,
                offer: data.offer,
                payment: data.payment,
                signature: data.signature,
              }
            : {
                status: "invalid",
                message: "Este link é inválido ou expirou.",
              },
        ),
      )
      .catch((error) => {
        if (!(error instanceof DOMException && error.name === "AbortError"))
          setState({
            status: "error",
            message: "Não foi possível validar este link.",
          });
      });
    return () => controller.abort();
  }, [token]);
  const appointment = state.appointment ?? null;

  /** Vaga da lista de espera: devolve o novo status (aceita, recusada ou já preenchida). */
  async function respondOffer(action: "accept-offer" | "decline-offer"): Promise<OfferStatus | null> {
    setSubmitting(true);
    setActionError("");
    try {
      const response = await fetch(
        `${API_URL}public/communications/actions/${encodeURIComponent(token)}/${action}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      const data = await response.json();
      if (!response.ok || data.status !== "success") throw new Error();
      return data.offer_status as OfferStatus;
    } catch {
      setActionError("Não foi possível registrar sua resposta. A vaga pode ter expirado.");
      return null;
    } finally {
      setSubmitting(false);
    }
  }

  /** Resposta à sessão: fica na mesma tela, para o paciente poder mudar de ideia. */
  async function respond(action: AppointmentAction, note: string): Promise<boolean> {
    setSubmitting(true);
    setActionError("");
    try {
      const response = await fetch(
        `${API_URL}public/communications/actions/${encodeURIComponent(token)}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ note }),
        },
      );
      const data = await response.json();
      if (!response.ok || data.status !== "success") throw new Error();
      return true;
    } catch {
      setActionError("Não foi possível registrar sua resposta. A sessão pode já ter acontecido ou o link expirou.");
      return false;
    } finally {
      setSubmitting(false);
    }
  }
  /** Falha de envio volta como mensagem: as respostas continuam na tela. */
  async function submitForm(answers: Record<string, unknown>): Promise<SubmitProblem | null> {
    try {
      const response = await fetch(
        `${API_URL}public/communications/actions/${encodeURIComponent(token)}/form-submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers }),
        },
      );
      const data = await response.json();
      if (response.status === 400 && typeof data.field === "number") {
        return { message: String(data.message), field: data.field };
      }
      if (!response.ok || data.status !== "success") throw new Error();
      setState({
        status: "success",
        purpose: "form_access",
        clinic_name: data.clinic_name,
        message: "Suas respostas foram enviadas com segurança. Pode fechar esta página.",
      });
      return null;
    } catch {
      return {
        message: "Não foi possível enviar. Suas respostas continuam aqui: verifique a conexão e tente de novo. Se continuar, peça um novo link à clínica.",
      };
    }
  }

  /** A clínica editou o formulário com a página aberta: traz as perguntas de agora. */
  async function reloadForm() {
    const response = await fetch(`${API_URL}public/communications/actions/${encodeURIComponent(token)}`, { cache: "no-store" });
    const data = await response.json();
    if (response.ok && data.form) setState((current) => ({ ...current, form: data.form }));
  }

  const Icon = appointment || state.offer
    ? CalendarCheck
    : state.purpose === "form_access" || state.purpose === "document_access" || state.signature
      ? FileText
      : state.payment
        ? CreditCard
        : ShieldCheck;
  if (state.status === "valid" && state.purpose === "form_access" && state.form) {
    return (
      <main>
        <PublicForm
          form={state.form}
          clinicName={state.clinic_name}
          token={token}
          expiresAt={state.expires_at}
          onSubmit={submitForm}
          onOutdated={reloadForm}
        />
      </main>
    );
  }
  return (
    <main className="grid min-h-screen place-items-center bg-background p-4">
      <section className="w-full max-w-2xl rounded-2xl border border-border bg-card p-7 shadow-xl sm:p-10">
        <div className="text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Icon className="h-7 w-7" />
          </span>
          <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-primary">
            {state.clinic_name || "Elo Terapêutico"}
          </p>
        </div>
        {state.status === "loading" && (
          <div className="mt-6 flex justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Validando link seguro...
          </div>
        )}
        {state.status === "valid" && state.payment && (
          <OnlinePayment token={token} apiUrl={API_URL} payment={state.payment} />
        )}
        {state.status === "valid" && state.signature && (
          <DocumentSignature token={token} apiUrl={API_URL} signature={state.signature} />
        )}
        {state.status === "valid" && state.offer && (
          <>
            <WaitlistOffer offer={state.offer} submitting={submitting} onRespond={respondOffer} />
            {actionError && (
              <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-center text-[13px] text-danger">
                {actionError}
              </p>
            )}
          </>
        )}
        {state.status === "valid" && appointment && (
          <>
            <AppointmentResponse appointment={appointment} submitting={submitting} onRespond={respond} />
            {actionError && (
              <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-center text-[13px] text-danger">
                {actionError}
              </p>
            )}
          </>
        )}
        {state.status === "valid" &&
          state.purpose === "document_access" &&
          state.document && (
            <div className="mt-5 text-center">
              <h1 className="text-2xl font-bold">Documento disponível</h1>
              <p className="mt-3 text-sm text-muted-foreground">
                {state.document.name}
              </p>
              <a
                href={`${API_URL}public/communications/actions/${encodeURIComponent(token)}/document-download`}
                className="mt-7 inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground"
              >
                <Download className="mr-2 h-4 w-4" />
                Baixar documento
              </a>
              <p className="mt-3 text-xs text-muted-foreground">
                Link pessoal e temporário. Você pode baixar de novo enquanto ele valer.
              </p>
            </div>
          )}
        {state.status === "success" && (
          <div className="text-center">
            <h1 className="mt-4 text-2xl font-bold">
              {state.purpose === "form_access" ? "Tudo certo, obrigado!" : "Ação registrada"}
            </h1>
            <p className="mt-3 text-sm text-muted-foreground">
              {state.message}
            </p>
          </div>
        )}
        {(state.status === "invalid" || state.status === "error") && (
          <div className="text-center">
            <h1 className="mt-4 text-2xl font-bold">Link indisponível</h1>
            <p className="mt-3 text-sm text-muted-foreground">
              {state.message}
            </p>
          </div>
        )}
        <div className="text-center">
          <Link
            href="/"
            className="mt-7 inline-block text-xs font-semibold text-primary hover:underline"
          >
            Voltar para o início
          </Link>
          <p className="mt-8 border-t border-border pt-5 text-[10px] leading-relaxed text-muted-foreground">
            Esta página é destinada a comunicações administrativas. Em caso de
            emergência, procure o serviço de emergência da sua região.
          </p>
        </div>
      </section>
    </main>
  );
}
