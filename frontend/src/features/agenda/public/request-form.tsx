"use client";

import { useEffect, useState } from "react";

import { maskCpf } from "@/lib/masks";

import {
  type BookingContext,
  type BookingForm,
  type Done,
  errorFields,
  errorMessage,
  MODALITY_LABEL,
  type Modality,
  type PublicTherapist,
} from "./booking-shared";

/** Dados de quem marca, consentimentos e envio do pedido do horário escolhido. */
export function RequestForm({
  base,
  therapist,
  rules,
  slot,
  form,
  onForm,
  modality,
  onModality,
  onBack,
  onTaken,
  onDone,
}: {
  base: string;
  therapist: PublicTherapist;
  rules: BookingContext;
  slot: string;
  form: BookingForm;
  onForm: React.Dispatch<React.SetStateAction<BookingForm>>;
  modality: Modality;
  onModality: (modality: Modality) => void;
  onBack: () => void;
  onTaken: (message: string) => void;
  onDone: (done: Done) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [policy, setPolicy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<BookingForm>) => onForm((current) => ({ ...current, ...patch }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      const response = await fetch(`${base}/${therapist.id}/request/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, whatsapp: undefined, whatsapp_reminders: form.whatsapp, start: slot, modality, consent, policy_accepted: policy }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429 || response.status === 403) {
        throw new Error("Muitas tentativas seguidas. Aguarde um minuto e tente de novo.");
      }
      if (!response.ok) {
        const message = errorMessage(data, "Não foi possível enviar o pedido. Confira os dados.");
        if ("start" in errorFields(data)) {
          onTaken(message);
          return;
        }
        throw new Error(message);
      }
      onDone(data as Done);
    } catch (err) {
      setError(err instanceof TypeError ? "Sem conexão. Confira a internet e tente de novo." : (err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="bk-panel" aria-label="Seus dados">
      <div className="bk-head">
        <h2>Seus dados</h2>
        <button type="button" className="bk-link" onClick={onBack}>
          Trocar horário
        </button>
      </div>
      <form onSubmit={submit} className="bk-form">
        {therapist.modalities.length > 1 ? (
          <div role="radiogroup" aria-label="Modalidade" className="bk-choice">
            {therapist.modalities.map((value) => (
              <button key={value} type="button" role="radio" aria-checked={modality === value} onClick={() => onModality(value)}>
                {MODALITY_LABEL[value]}
              </button>
            ))}
          </div>
        ) : (
          <p>Atendimento {MODALITY_LABEL[modality].toLowerCase()}.</p>
        )}
        {modality === "online" ? (
          <p className="bk-note">Sessão online: você entra pelo navegador do celular ou do computador, sem instalar nada. A clínica envia o link de acesso.</p>
        ) : null}
        <label>
          Nome completo
          <input required minLength={3} maxLength={160} autoComplete="name" value={form.full_name} onChange={(event) => set({ full_name: event.target.value })} />
        </label>
        <div className="bk-two">
          <label>
            E-mail
            <input required type="email" autoComplete="email" value={form.email} onChange={(event) => set({ email: event.target.value })} />
          </label>
          <label>
            Celular com DDD
            <input
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              minLength={10}
              maxLength={20}
              value={form.phone}
              onChange={(event) => set({ phone: event.target.value })}
            />
          </label>
        </div>
        <label>
          Recado, se quiser
          <textarea
            maxLength={300}
            rows={2}
            placeholder="Não precisa contar detalhes de saúde."
            value={form.message}
            onChange={(event) => set({ message: event.target.value })}
          />
        </label>
        {rules.require_cpf ? (
          <label>
            CPF
            <input required inputMode="numeric" autoComplete="off" maxLength={14} value={form.cpf} onChange={(event) => set({ cpf: maskCpf(event.target.value) })} />
          </label>
        ) : null}
        {rules.require_verification ? (
          <PhoneCode base={base} phone={form.phone} code={form.code} onCode={(code) => set({ code })} />
        ) : null}
        {/* Armadilha para robôs: escondida de pessoas e leitores de tela. */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="hidden"
          value={form.website}
          onChange={(event) => set({ website: event.target.value })}
        />
        {rules.policy ? (
          <div className="bk-box">
            <details open>
              <summary>Política de cancelamento</summary>
              <p>{rules.policy}</p>
            </details>
            <label className="bk-check">
              <input type="checkbox" required checked={policy} onChange={(event) => setPolicy(event.target.checked)} />
              <span>Li e aceito a política de cancelamento.</span>
            </label>
          </div>
        ) : null}
        {rules.whatsapp_reminders ? (
          <label className="bk-check">
            <input type="checkbox" checked={form.whatsapp} onChange={(event) => set({ whatsapp: event.target.checked })} />
            <span>Quero receber os lembretes também pelo WhatsApp.</span>
          </label>
        ) : null}
        <label className="bk-check">
          <input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>Autorizo a clínica a usar estes dados para combinar e lembrar o atendimento.</span>
        </label>
        {error ? (
          <p role="alert" className="bk-error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="bk-btn" disabled={sending}>
          {sending ? "Enviando…" : therapist.requires_approval ? "Pedir este horário" : "Agendar"}
        </button>
      </form>
    </section>
  );
}

/** Código de 6 números enviado ao WhatsApp, com espera para pedir outro. */
function PhoneCode({ base, phone, code, onCode }: { base: string; phone: string; code: string; onCode: (code: string) => void }) {
  const [sentTo, setSentTo] = useState("");
  const [wait, setWait] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const digits = phone.replace(/\D/g, "");

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function send() {
    setSending(true);
    setError("");
    try {
      const response = await fetch(`${base}/code/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429 || response.status === 403) throw new Error("Muitas tentativas. Aguarde um minuto.");
      if (!response.ok) throw new Error(errorMessage(data, "Não foi possível enviar o código."));
      setSentTo(digits);
      setWait(60);
      onCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar o código.");
    } finally {
      setSending(false);
    }
  }

  const current = sentTo === digits && sentTo !== "";
  return (
    <div className="bk-box">
      <b>Confirme o seu celular</b>
      <p>
        {current
          ? "Digite o código de 6 números que chegou no seu WhatsApp. Vale por 10 minutos."
          : "Enviamos um código para o WhatsApp do celular informado."}
      </p>
      <div className="bk-code">
        {current ? (
          <input
            required
            aria-label="Código de 6 números"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(event) => onCode(event.target.value.replace(/\D/g, ""))}
          />
        ) : null}
        <button type="button" disabled={sending || wait > 0 || digits.length < 10} onClick={() => void send()}>
          {sending ? "Enviando…" : wait > 0 ? `Enviar outro em ${wait}s` : current ? "Enviar outro" : "Enviar código"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="bk-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
