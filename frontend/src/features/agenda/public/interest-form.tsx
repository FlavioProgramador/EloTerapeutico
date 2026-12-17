"use client";

import { useState } from "react";

import { errorMessage, type Modality, type PublicTherapist } from "./booking-shared";

const PERIODS = [
  ["any", "Qualquer"],
  ["morning", "Manhã"],
  ["afternoon", "Tarde"],
  ["evening", "Noite"],
] as const;

/** Sem horário que sirva: deixa o contato e recebe um e-mail quando abrir vaga. */
export function InterestForm({
  base,
  therapist,
  modality,
  onBack,
  onDone,
}: {
  base: string;
  therapist: PublicTherapist;
  modality: Modality | null;
  onBack: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", website: "" });
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>("any");
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      const response = await fetch(`${base}/${therapist.id}/interest/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, period, modality: modality ?? "", consent }),
      });
      if (response.status === 429 || response.status === 403) throw new Error("Muitas tentativas seguidas. Aguarde um minuto e tente de novo.");
      if (!response.ok) throw new Error(errorMessage(await response.json().catch(() => ({})), "Não foi possível registrar o aviso."));
      onDone();
    } catch (err) {
      setError(err instanceof TypeError ? "Sem conexão. Confira a internet e tente de novo." : (err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="bk-panel" aria-label="Aviso de vaga">
      <div className="bk-head">
        <h2>Aviso de vaga</h2>
        <button type="button" className="bk-link" onClick={onBack}>
          Ver horários
        </button>
      </div>
      <form onSubmit={submit} className="bk-form">
        <div role="radiogroup" aria-label="Período que serve" className="bk-choice">
          {PERIODS.map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={period === value} onClick={() => setPeriod(value)}>
              {label}
            </button>
          ))}
        </div>
        <label>
          Nome completo
          <input required minLength={3} maxLength={160} autoComplete="name" value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} />
        </label>
        <div className="bk-two">
          <label>
            E-mail
            <input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          </label>
          <label>
            Celular, se quiser
            <input type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          </label>
        </div>
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="hidden"
          value={form.website}
          onChange={(event) => setForm({ ...form, website: event.target.value })}
        />
        <label className="bk-check">
          <input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>Autorizo a clínica a usar estes dados para me avisar de um horário livre.</span>
        </label>
        {error ? (
          <p role="alert" className="bk-error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="bk-btn" disabled={sending}>
          {sending ? "Enviando…" : "Quero o aviso"}
        </button>
      </form>
    </section>
  );
}
