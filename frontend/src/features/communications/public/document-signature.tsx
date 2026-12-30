"use client";

import { type FormEvent, useId, useState } from "react";
import { CheckCircle2, Download, FileText, Loader2, Lock, XCircle } from "lucide-react";

import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { isSigned, type SignatureDrawing } from "@/lib/signature-drawing";
import { cn } from "@/lib/utils";

import { SignatureChoice } from "./signature-choice";
import { formatCpf, readyToSign, type SignatureField, type SignatureMethod } from "./signature-form";

export interface PublicSignature {
  state: "pending" | "expired" | "signed" | "declined";
  title: string;
  document_number: string;
  signer_role: "patient" | "guardian";
  signer_name: string;
  email: string;
  expires_at: string;
  signed_at: string | null;
  consent_text: string;
  code_minutes: number;
}

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short" });
const primary =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60";
const outline =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border px-6 text-[15px] font-medium transition hover:bg-secondary disabled:opacity-60";

/** Leitura, assinatura ou recusa do documento, para quem recebeu o link pessoal. */
export function DocumentSignature({ token, apiUrl, signature: initial }: { token: string; apiUrl: string; signature: PublicSignature }) {
  const ids = useId();
  const base = `${apiUrl}public/communications/actions/${encodeURIComponent(token)}`;
  const [signature, setSignature] = useState(initial);
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const [cpf, setCpf] = useState("");
  const [method, setMethod] = useState<SignatureMethod>("drawn");
  const [drawing, setDrawing] = useState<SignatureDrawing | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: SignatureField | "" } | null>(null);

  async function post(action: string, body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${base}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as { message?: string; field?: SignatureField; signature?: PublicSignature };
      if (!response.ok) {
        setError({ message: data.message || "Não foi possível concluir agora. Tente de novo em instantes.", field: data.field ?? "" });
        return false;
      }
      if (data.signature) setSignature(data.signature);
      return true;
    } catch {
      setError({ message: "Sem conexão. O que você preencheu continua aqui: tente de novo.", field: "" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    if (await post("signature-code", {})) {
      setCodeSent(true);
      setCode("");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (codeSent) void post("sign", { name, cpf, code, accepted, ...(method === "drawn" ? { drawing } : {}) });
    else void sendCode();
  }

  const invalid = (field: SignatureField) => error?.field === field || undefined;
  const documentUrl = `${base}/signature-document`;
  const heading = (
    <div className="text-center">
      <h1 className="mt-4 text-2xl font-bold">{signature.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Documento {signature.document_number}</p>
    </div>
  );

  if (signature.state !== "pending") {
    const signed = signature.state === "signed";
    const text = {
      signed: `Assinado${signature.signed_at ? ` em ${dateTime.format(new Date(signature.signed_at))}` : ""}. A clínica já recebeu.`,
      declined: "Você recusou este documento. A clínica foi avisada.",
      expired: "O prazo para assinar terminou. Peça um novo link à clínica.",
    }[signature.state];
    return (
      <div>
        {heading}
        <div
          role="status"
          className={cn("mt-6 flex items-start gap-2.5 rounded-2xl px-4 py-3.5 text-sm", signed ? "bg-success-soft text-success" : "bg-secondary")}
        >
          {signed ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          <span>{text}</span>
        </div>
        {signed ? (
          <a href={documentUrl} target="_blank" rel="noreferrer" className={cn(primary, "mt-5")}>
            <Download className="size-4" aria-hidden="true" /> Abrir a versão assinada
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {heading}
      <p className="mt-4 text-center text-sm text-muted-foreground">
        Olá, {signature.signer_name.split(" ")[0]}. Leia o documento antes de assinar
        {signature.signer_role === "guardian" ? ", como responsável legal" : ""}.
      </p>
      <a
        href={documentUrl}
        target="_blank"
        rel="noreferrer"
        onClick={() => setOpened(true)}
        className={cn(opened ? outline : primary, "mt-5")}
      >
        <FileText className="size-4" aria-hidden="true" /> {opened ? "Abrir o documento de novo" : "Ler o documento"}
      </a>

      {declining ? (
        <form
          className="mt-6 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void post("decline-signature", { reason });
          }}
        >
          <label htmlFor={`${ids}-reason`} className="text-sm font-medium">
            Por que você não vai assinar? <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <textarea id={`${ids}-reason`} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} className={fieldTextareaClass} />
          <button type="submit" disabled={busy} className={outline}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Confirmar que não vou assinar
          </button>
          <button type="button" onClick={() => setDeclining(false)} className="text-[13px] font-medium text-primary hover:underline">
            Voltar
          </button>
        </form>
      ) : opened ? (
        <form className="mt-6 grid gap-4" onSubmit={submit} noValidate>
          <div>
            <label htmlFor={`${ids}-name`} className="text-sm font-medium">Nome completo</label>
            <input id={`${ids}-name`} value={name} autoComplete="name" maxLength={255} aria-invalid={invalid("name")} onChange={(event) => setName(event.target.value)} className={cn("mt-1.5", fieldControlClass)} />
          </div>
          <div>
            <label htmlFor={`${ids}-cpf`} className="text-sm font-medium">CPF</label>
            <input id={`${ids}-cpf`} value={cpf} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" aria-invalid={invalid("cpf")} onChange={(event) => setCpf(formatCpf(event.target.value))} className={cn("mt-1.5", fieldControlClass)} />
          </div>
          <SignatureChoice
            method={method}
            onMethod={setMethod}
            drawing={drawing}
            onDrawing={setDrawing}
            name={name}
            invalid={invalid("signature")}
            disabled={busy}
          />
          <label className="flex items-start gap-3 text-sm leading-relaxed">
            <input type="checkbox" checked={accepted} aria-invalid={invalid("accepted")} onChange={(event) => setAccepted(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary" />
            <span>{signature.consent_text}</span>
          </label>
          {codeSent ? (
            <div>
              <label htmlFor={`${ids}-code`} className="text-sm font-medium">Código de 6 dígitos</label>
              <input id={`${ids}-code`} value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-invalid={invalid("code")} aria-describedby={`${ids}-code-help`} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} className={cn("mt-1.5 text-center text-lg tracking-[0.4em]", fieldControlClass)} />
              <p id={`${ids}-code-help`} className="mt-1.5 text-xs text-muted-foreground">
                Enviado para {signature.email}. Vale {signature.code_minutes} minutos.{" "}
                <button type="button" disabled={busy} onClick={() => void sendCode()} className="font-medium text-primary hover:underline">
                  Enviar outro
                </button>
              </p>
            </div>
          ) : null}
          {error ? <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">{error.message}</p> : null}
          <button type="submit" disabled={busy || !readyToSign({ name, cpf, accepted, method, drawn: isSigned(drawing), codeSent, code })} className={primary}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {codeSent ? "Assinar documento" : "Receber código por e-mail"}
          </button>
          <p className="inline-flex items-start justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> Data, hora, IP e navegador ficam registrados como prova da assinatura.
          </p>
        </form>
      ) : null}

      {!declining ? (
        <button type="button" onClick={() => { setError(null); setDeclining(true); }} className="mx-auto mt-5 block text-[13px] text-muted-foreground hover:text-foreground hover:underline">
          Não vou assinar
        </button>
      ) : error ? (
        <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">{error.message}</p>
      ) : null}
    </div>
  );
}
