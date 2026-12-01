"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, CalendarClock, ChevronLeft, ChevronRight, Clock3, Loader2, MapPin, Video } from "lucide-react";

import { fieldControlClass } from "@/lib/form-styles";
import { maskCpf } from "@/lib/masks";
import { cn } from "@/lib/utils";

import { brandStyle } from "./booking-brand";

// Pelo BFF, como as demais páginas públicas: o navegador não fala direto com a API.
const API_URL = "/api/backend/";

type Modality = "in_person" | "online";

interface PublicTherapist {
  id: string;
  name: string;
  session_minutes: number;
  modalities: Modality[];
  intro: string;
  requires_approval: boolean;
}

interface Context {
  clinic_name: string;
  therapists: PublicTherapist[];
  primary_color: string;
  secondary_color: string;
  welcome: string;
  description: string;
  policy: string;
  has_logo: boolean;
  has_banner: boolean;
  require_cpf: boolean;
  require_verification: boolean;
  verification_available: boolean;
}

interface Done {
  status: "pending" | "confirmed";
  start: string;
  therapist: string;
}

const MODALITY_LABEL: Record<Modality, string> = { in_person: "Presencial", online: "Online" };
const dayTitle = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short" });
const hourFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fullFormat = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "2-digit",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** "dom., 29 de nov." -> "Dom., 29 de nov." (só a primeira letra). */
function firstUpper(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isoDate(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function addDays(value: string, days: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

/** Campos com erro: a API os devolve dentro de `error.details`. */
function errorFields(data: unknown): Record<string, unknown> {
  const body = (data ?? {}) as { error?: { details?: unknown } };
  const details = body.error?.details;
  return (details && typeof details === "object" ? details : body) as Record<string, unknown>;
}

function errorMessage(data: unknown, fallback: string) {
  if (data && typeof data === "object") {
    for (const value of Object.values(errorFields(data))) {
      if (typeof value === "string") return value;
      if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    }
  }
  return fallback;
}

/** Página pública: escolher profissional, dia e horário e mandar o pedido. */
export function PublicBooking({ slug }: { slug: string }) {
  const base = `${API_URL}public/booking/${encodeURIComponent(slug)}`;
  const [context, setContext] = useState<Context | null>(null);
  const [loadError, setLoadError] = useState("");
  const [therapistId, setTherapistId] = useState<string>("");
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${base}/`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 404 ? "not_found" : "error");
        const data = (await response.json()) as Context;
        setContext(data);
        if (data.therapists.length === 1) setTherapistId(data.therapists[0].id);
      })
      .catch((error: Error) => {
        if (error.name === "AbortError") return;
        setLoadError(
          error.message === "not_found"
            ? "Não encontramos esta página de agendamento. Confira o link com a clínica."
            : "Não foi possível abrir a agenda agora. Tente de novo em instantes.",
        );
      });
    return () => controller.abort();
  }, [base]);

  const therapist = context?.therapists.find((item) => item.id === therapistId) ?? null;

  return (
    <main
      className="min-h-screen bg-background px-4 py-8 sm:py-12"
      style={brandStyle(context?.primary_color, context?.secondary_color) as React.CSSProperties}
    >
      <section className="mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        {context?.has_banner || context?.primary_color || context?.secondary_color ? (
          <div className="h-32 bg-[var(--brand-band)] sm:h-40">
            {context.has_banner ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${base}/images/banner/`} alt="" className="size-full object-cover" />
            ) : null}
          </div>
        ) : null}
        <div className="p-6 sm:p-10">
        <header className="text-center">
          {context?.has_logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${base}/images/logo/`} alt="" className="mx-auto h-20 max-w-48 object-contain" />
          ) : (
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
              <CalendarClock className="h-7 w-7" aria-hidden="true" />
            </span>
          )}
          <p className="mt-5 text-sm font-medium">{context?.clinic_name || "Agendamento"}</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">{done ? "Pronto" : "Escolha um horário"}</h1>
          {!done && context?.welcome ? (
            <p className="mx-auto mt-2 max-w-[52ch] text-sm text-muted-foreground">{context.welcome}</p>
          ) : null}
          {!done && context?.description ? (
            <details className="mx-auto mt-3 max-w-[60ch] text-left text-sm">
              <summary className="cursor-pointer rounded text-center font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Sobre a clínica
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{context.description}</p>
            </details>
          ) : null}
        </header>

        {!context && !loadError ? (
          <p className="mt-8 flex justify-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando a agenda...
          </p>
        ) : loadError ? (
          <p role="alert" className="mt-8 rounded-xl bg-danger-soft px-4 py-3 text-center text-sm text-danger">
            {loadError}
          </p>
        ) : done ? (
          <Confirmation done={done} />
        ) : context && !context.verification_available ? (
          <p role="alert" className="mt-8 text-center text-sm text-muted-foreground">
            O agendamento online está indisponível no momento. Fale com a clínica para marcar.
          </p>
        ) : context && context.therapists.length === 0 ? (
          <p className="mt-8 text-center text-sm text-muted-foreground">
            No momento não há horários abertos para agendamento online. Fale com a clínica.
          </p>
        ) : (
          <div className="mt-8 grid gap-6">
            {context && context.therapists.length > 1 ? (
              <div role="radiogroup" aria-label="Profissional" className="grid gap-2">
                <p className="text-sm font-medium">Com quem?</p>
                {context.therapists.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={therapistId === item.id}
                    onClick={() => setTherapistId(item.id)}
                    className={cn(
                      "rounded-xl border px-4 py-3 text-left transition",
                      therapistId === item.id ? "border-primary bg-primary-soft" : "border-border hover:bg-secondary",
                    )}
                  >
                    <span className="font-medium">{item.name}</span>
                    {item.intro ? <span className="mt-0.5 block text-xs text-muted-foreground">{item.intro}</span> : null}
                  </button>
                ))}
              </div>
            ) : therapist ? (
              <div className="rounded-xl bg-secondary/50 px-4 py-3 text-center">
                <p className="font-medium">{therapist.name}</p>
                {therapist.intro ? <p className="mt-0.5 text-sm text-muted-foreground">{therapist.intro}</p> : null}
              </div>
            ) : null}
            {therapist ? (
              <BookingFlow key={therapist.id} base={base} therapist={therapist} rules={context as Context} onDone={setDone} />
            ) : null}
          </div>
        )}
        </div>
      </section>
      <p className="mx-auto mt-4 max-w-2xl text-center text-xs text-muted-foreground">
        Seus dados vão só para a clínica, para combinar o atendimento.
      </p>
    </main>
  );
}

function BookingFlow({
  base,
  therapist,
  rules,
  onDone,
}: {
  base: string;
  therapist: PublicTherapist;
  rules: Context;
  onDone: (done: Done) => void;
}) {
  const today = useMemo(() => isoDate(new Date()), []);
  const [weekStart, setWeekStart] = useState(today);
  const [days, setDays] = useState<Record<string, string[]> | null>(null);
  const [slotsError, setSlotsError] = useState(false);
  const [day, setDay] = useState("");
  const [slot, setSlot] = useState("");

  // Só troca o estado quando a resposta chega; o "carregando" é ligado por quem pede.
  const load = useCallback(() => {
    const controller = new AbortController();
    fetch(`${base}/${therapist.id}/slots/?start=${weekStart}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("error");
        const data = (await response.json()) as { days: Record<string, string[]> };
        setSlotsError(false);
        setDays(data.days);
        const first = Object.keys(data.days)[0] ?? "";
        setDay((current) => (current && data.days[current] ? current : first));
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") setSlotsError(true);
      });
    return controller;
  }, [base, therapist.id, weekStart]);

  useEffect(() => {
    const controller = load();
    return () => controller.abort();
  }, [load]);

  const dayKeys = days ? Object.keys(days) : [];

  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setDays(null);
            setWeekStart((value) => addDays(value, -7));
          }}
          disabled={weekStart <= today}
          aria-label="Semana anterior"
          className="grid size-9 place-items-center rounded-full border border-border disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <p className="text-sm text-muted-foreground">
          {dayTitle.format(new Date(`${weekStart}T12:00:00`))} a {dayTitle.format(new Date(`${addDays(weekStart, 6)}T12:00:00`))}
        </p>
        <button
          type="button"
          onClick={() => {
            setDays(null);
            setWeekStart((value) => addDays(value, 7));
          }}
          aria-label="Próxima semana"
          className="grid size-9 place-items-center rounded-full border border-border"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {!days && !slotsError ? (
        <p className="flex justify-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Buscando horários...
        </p>
      ) : slotsError ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-center text-sm text-danger">
          Não foi possível buscar os horários.{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              setSlotsError(false);
              setDays(null);
              load();
            }}
          >
            Tentar de novo
          </button>
        </p>
      ) : dayKeys.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          Sem horários livres nesta semana. Veja a próxima.
        </p>
      ) : (
        <>
          <div role="tablist" aria-label="Dias com horário" className="flex gap-2 overflow-x-auto pb-1">
            {dayKeys.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={day === key}
                onClick={() => {
                  setDay(key);
                  setSlot("");
                }}
                className={cn(
                  "shrink-0 rounded-xl border px-3 py-2 text-sm",
                  day === key ? "border-[var(--brand,var(--color-primary))] bg-[var(--brand,var(--color-primary))] text-[var(--on-brand,var(--color-primary-foreground))]" : "border-border hover:bg-secondary",
                )}
              >
                {firstUpper(dayTitle.format(new Date(`${key}T12:00:00`)))}
              </button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Horários" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {(days?.[day] ?? []).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={slot === value}
                onClick={() => setSlot(value)}
                className={cn(
                  "rounded-xl border px-2 py-2.5 text-sm tabular-nums",
                  slot === value
                    ? "border-[var(--brand,var(--color-primary))] bg-[var(--brand,var(--color-primary))] font-medium text-[var(--on-brand,var(--color-primary-foreground))]"
                    : "border-border hover:bg-secondary",
                )}
              >
                {hourFormat.format(new Date(value))}
              </button>
            ))}
          </div>
        </>
      )}

      {slot ? (
        <RequestForm
          base={base}
          therapist={therapist}
          rules={rules}
          slot={slot}
          onTaken={() => {
            setSlot("");
            setDays(null);
            load();
          }}
          onDone={onDone}
        />
      ) : null}
    </div>
  );
}

function RequestForm({
  base,
  therapist,
  rules,
  slot,
  onTaken,
  onDone,
}: {
  base: string;
  therapist: PublicTherapist;
  rules: Context;
  slot: string;
  onTaken: () => void;
  onDone: (done: Done) => void;
}) {
  const [modality, setModality] = useState<Modality>(therapist.modalities[0] ?? "online");
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", message: "", website: "", cpf: "", code: "" });
  const [consent, setConsent] = useState(false);
  const [policy, setPolicy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const inputClass = cn("mt-1.5", fieldControlClass);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      const response = await fetch(`${base}/${therapist.id}/request/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, start: slot, modality, consent, policy_accepted: policy }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429 || response.status === 403) {
        throw new Error("Muitas tentativas seguidas. Aguarde um minuto e tente de novo.");
      }
      if (!response.ok) {
        const message = errorMessage(data, "Não foi possível enviar o pedido. Confira os dados.");
        if ("start" in errorFields(data)) onTaken();
        throw new Error(message);
      }
      onDone(data as Done);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar o pedido.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 border-t border-border pt-5">
      <p className="text-sm">
        <span className="font-medium">{firstUpper(fullFormat.format(new Date(slot)))}</span>
        <span className="text-muted-foreground"> · {therapist.session_minutes} min</span>
      </p>

      {therapist.modalities.length > 1 ? (
        <div role="radiogroup" aria-label="Modalidade" className="grid grid-cols-2 gap-2">
          {therapist.modalities.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={modality === value}
              onClick={() => setModality(value)}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm",
                modality === value ? "border-primary bg-primary-soft font-medium text-primary" : "border-border hover:bg-secondary",
              )}
            >
              {value === "online" ? <Video className="h-4 w-4" aria-hidden="true" /> : <MapPin className="h-4 w-4" aria-hidden="true" />}
              {MODALITY_LABEL[value]}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Atendimento {MODALITY_LABEL[modality].toLowerCase()}.</p>
      )}

      <label className="text-sm font-medium">
        Nome completo
        <input
          required
          minLength={3}
          maxLength={160}
          autoComplete="name"
          className={inputClass}
          value={form.full_name}
          onChange={(event) => setForm({ ...form, full_name: event.target.value })}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          E-mail
          <input
            required
            type="email"
            autoComplete="email"
            className={inputClass}
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
        </label>
        <label className="text-sm font-medium">
          Celular com DDD
          <input
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            minLength={10}
            maxLength={20}
            className={inputClass}
            value={form.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
          />
        </label>
      </div>
      <label className="text-sm font-medium">
        Recado (opcional)
        <textarea
          maxLength={300}
          rows={2}
          className={cn(inputClass, "min-h-20")}
          placeholder="Algo que ajude a clínica a se preparar. Não precisa contar detalhes de saúde."
          value={form.message}
          onChange={(event) => setForm({ ...form, message: event.target.value })}
        />
      </label>
      {rules.require_cpf ? (
        <label className="text-sm font-medium">
          CPF
          <input
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={14}
            className={inputClass}
            value={form.cpf}
            onChange={(event) => setForm({ ...form, cpf: maskCpf(event.target.value) })}
          />
        </label>
      ) : null}
      {rules.require_verification ? (
        <PhoneCode base={base} phone={form.phone} code={form.code} onCode={(code) => setForm({ ...form, code })} />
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
        onChange={(event) => setForm({ ...form, website: event.target.value })}
      />
      <label className="flex items-start gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          required
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          className="mt-0.5 size-4 accent-primary"
        />
        Autorizo a clínica a usar estes dados para combinar e lembrar o atendimento.
      </label>
      {rules.policy ? (
        <div className="grid gap-2">
          <details className="rounded-xl border border-border px-4 py-3 text-sm" open>
            <summary className="cursor-pointer font-medium">Política de cancelamento</summary>
            <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{rules.policy}</p>
          </details>
          <label className="flex items-start gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              required
              checked={policy}
              onChange={(event) => setPolicy(event.target.checked)}
              className="mt-0.5 size-4 accent-primary"
            />
            Li e aceito a política de cancelamento.
          </label>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={sending}
        className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--brand,var(--color-primary))] px-6 text-[15px] font-medium text-[var(--on-brand,var(--color-primary-foreground))] transition hover:opacity-90 disabled:opacity-60"
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarCheck className="h-4 w-4" aria-hidden="true" />}
        {therapist.requires_approval ? "Pedir este horário" : "Agendar"}
      </button>
    </form>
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
    <div className="grid gap-2 rounded-xl border border-border p-4">
      <p className="text-sm font-medium">Confirme o seu celular</p>
      <p className="text-xs text-muted-foreground">
        {current ? "Digite o código de 6 números que chegou no seu WhatsApp. Vale por 10 minutos." : "Enviamos um código para o WhatsApp do celular informado."}
      </p>
      <div className="flex flex-wrap gap-2">
        {current ? (
          <input
            required
            aria-label="Código de 6 números"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            className={cn(fieldControlClass, "w-36 text-center font-mono text-lg tracking-[0.3em]")}
            value={code}
            onChange={(event) => onCode(event.target.value.replace(/\D/g, ""))}
          />
        ) : null}
        <button
          type="button"
          disabled={sending || wait > 0 || digits.length < 10}
          onClick={() => void send()}
          className="inline-flex h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium transition hover:bg-secondary disabled:opacity-60"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {wait > 0 ? `Enviar outro em ${wait}s` : current ? "Enviar outro" : "Enviar código"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Confirmation({ done }: { done: Done }) {
  const confirmed = done.status === "confirmed";
  return (
    <div className="mt-8 grid gap-4 text-center" role="status">
      <span
        className={cn(
          "mx-auto grid size-12 place-items-center rounded-full",
          confirmed ? "bg-success-soft text-success" : "bg-info-soft text-info",
        )}
      >
        {confirmed ? <CalendarCheck className="h-6 w-6" aria-hidden="true" /> : <Clock3 className="h-6 w-6" aria-hidden="true" />}
      </span>
      <div>
        <p className="font-medium">{confirmed ? "Sessão confirmada" : "Pedido enviado"}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {firstUpper(fullFormat.format(new Date(done.start)))} · com {done.therapist}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        {confirmed
          ? "Você recebe a confirmação por e-mail e um lembrete antes da sessão."
          : "O horário fica reservado enquanto a clínica confirma. A resposta chega por e-mail."}
      </p>
    </div>
  );
}
