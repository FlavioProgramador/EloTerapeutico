"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Download, Loader2, MapPin, MessageCircle, Phone } from "lucide-react";

import { landingSans, landingSerif } from "@/features/landing/fonts";
import { maskCpf } from "@/lib/masks";

import "./booking.css";
import { brandStyle } from "./booking-brand";
import { type ClinicContact, googleCalendarUrl, icsFile, mapsUrl, phoneLabel, phoneUrl, whatsappUrl } from "./booking-contact";
import { addDays, balancedRows, byPeriod, headline, isoDate, monogram, weekLabel, weekOf } from "./booking-view";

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
  /** Perfil: só vem preenchido quando o profissional escolhe mostrar. */
  title: string;
  council: string;
  specialties: string[];
  bio: string;
  has_photo: boolean;
  /** Valor de referência, quando a clínica escolhe mostrar. */
  price: string | null;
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
  /** Só vem quando a clínica escolhe mostrar. */
  contact?: ClinicContact | null;
  faq?: Array<{ question: string; answer: string }>;
  /** O número de WhatsApp da clínica está conectado. */
  whatsapp_reminders?: boolean;
}

interface Done {
  status: "pending" | "confirmed";
  start: string;
  therapist: string;
}

const MODALITY_LABEL: Record<Modality, string> = { in_person: "Presencial", online: "Online" };
const EMPTY_FORM = { full_name: "", email: "", phone: "", message: "", website: "", cpf: "", code: "", whatsapp: false };
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const hourFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const nextLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });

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

type Step = "pick" | "form" | "done" | "interest" | "waiting";

function leadText(step: Step, slot: string, done: Done | null, welcome: string) {
  if (step === "interest") return "Deixe seu contato e o período que serve. Mandamos um e-mail quando abrir um horário.";
  if (step === "waiting") return "Assim que abrir um horário que combine, você recebe um e-mail. Quem marcar primeiro fica com ele.";
  if (step === "done") {
    return done?.status === "confirmed"
      ? "Você recebe a confirmação por e-mail e um lembrete antes da sessão."
      : "O horário fica reservado enquanto a clínica confirma. A resposta chega por e-mail.";
  }
  if (step === "form") return "Falta só dizer quem é você.";
  if (slot) return "Se for esse, é só continuar.";
  return welcome || "Escolha um dia e um horário. Leva um minuto e você não precisa criar conta.";
}

/** Página pública: escolher profissional, dia e horário e mandar o pedido. */
export function PublicBooking({ slug }: { slug: string }) {
  const base = `${API_URL}public/booking/${encodeURIComponent(slug)}`;
  const [context, setContext] = useState<Context | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [therapistId, setTherapistId] = useState("");
  const [step, setStep] = useState<Step>("pick");
  const [slot, setSlot] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [notice, setNotice] = useState("");
  // Ficam aqui para não se perderem quando a pessoa volta e troca o horário.
  const [form, setForm] = useState(EMPTY_FORM);
  const [modality, setModality] = useState<Modality | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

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
        setNotFound(error.message === "not_found");
        setLoadError(
          error.message === "not_found"
            ? "Não encontramos esta página de agendamento. Confira o link com a clínica."
            : "Não foi possível abrir a agenda agora. Tente de novo em instantes.",
        );
      });
    return () => controller.abort();
  }, [base]);

  const therapist = context?.therapists.find((item) => item.id === therapistId) ?? null;
  const chosen: Modality =
    modality && therapist?.modalities.includes(modality) ? modality : (therapist?.modalities[0] ?? "online");
  const closed = loadError
    ? loadError
    : context && !context.verification_available
      ? "O agendamento online está indisponível no momento. Fale com a clínica para marcar."
      : context && context.therapists.length === 0
        ? "No momento não há horários abertos para agendamento online. Fale com a clínica."
        : "";
  const [first, second] = loadError ? (notFound ? ["Página", "não encontrada."] : ["Só um", "instante."]) : closed
      ? ["Agenda", "fechada."]
      : step === "interest"
        ? ["Quer um", "aviso?"]
        : step === "waiting"
          ? ["Combinado,", "avisamos."]
          : headline(slot, done?.status);

  function go(next: typeof step) {
    setStep(next);
    // No celular a etapa nova fica abaixo do título; no computador, ao lado.
    requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
      if (next !== "done" && next !== "waiting" && window.matchMedia("(max-width: 900px)").matches) panelRef.current?.scrollIntoView({ block: "start" });
      else window.scrollTo({ top: 0 });
    });
  }

  const people = step === "form" && therapist ? [therapist] : (context?.therapists ?? []);
  const name = context?.clinic_name || "Agendamento";

  return (
    <div
      className={`bk ${landingSans.variable} ${landingSerif.variable}`}
      style={brandStyle(context?.primary_color, context?.secondary_color) as React.CSSProperties}
    >
      <div className="bk-wrap">
        <header className="bk-top">
          <div className="bk-brand">
            {context?.has_logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${base}/images/logo/`} alt="" />
            ) : (
              <span className="bk-mono" aria-hidden="true">
                {monogram(name)}
              </span>
            )}
            {context || loadError ? <span>{name}</span> : null}
          </div>
          {context?.contact?.phone ? <ContactLink phone={context.contact.phone} /> : <p className="bk-side-note">Agendamento online</p>}
        </header>
        {context?.has_banner ? (
          <div className="bk-banner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/images/banner/`} alt="" />
          </div>
        ) : context?.secondary_color ? (
          <div className="bk-banner is-band" aria-hidden="true" />
        ) : null}
      </div>

      <main className="bk-wrap bk-main">
        <div className={closed ? "bk-grid is-closed" : "bk-grid"}>
          <div className="bk-left">
            <h1 className="bk-title" aria-live="polite">
              {/* A chave refaz a entrada só quando o texto muda. */}
              <span key={first}>
                <em>{first}</em>
              </span>
              <span key={`2-${second}`}>
                <i>{second}</i>
              </span>
            </h1>
            <p className="bk-lead">{closed || leadText(step, slot, done, context?.welcome ?? "")}</p>
            {step === "pick" && context?.description ? (
              <details className="bk-about">
                <summary>Sobre a clínica</summary>
                <p>{context.description}</p>
              </details>
            ) : null}
            {!closed && step !== "done" && step !== "waiting" && people.length > 0 ? (
              <div className="bk-who" role={people.length > 1 ? "radiogroup" : undefined} aria-label={people.length > 1 ? "Profissional" : undefined}>
                {people.map((item) => {
                  const text = <PersonText base={base} person={item} />;
                  return people.length > 1 ? (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={therapistId === item.id}
                      className="bk-person"
                      onClick={() => {
                        if (item.id === therapistId) return;
                        setTherapistId(item.id);
                        setSlot("");
                        setNotice("");
                      }}
                    >
                      <span className="bk-dot" aria-hidden="true" />
                      {text}
                    </button>
                  ) : (
                    <div key={item.id} className="bk-person">
                      {text}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {step === "pick" && therapist?.bio ? (
              <details className="bk-about">
                <summary>Sobre {therapist.name.split(" ")[0]}</summary>
                <p>{therapist.bio}</p>
              </details>
            ) : null}
          </div>

          <div ref={panelRef} tabIndex={-1} style={{ outline: "none", minWidth: 0, scrollMarginTop: 12 }}>
            {closed ? null : !context ? (
              <div className="bk-panel">
                <p className="bk-state" role="status">
                  <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Abrindo a agenda…
                </p>
              </div>
            ) : done && therapist ? (
              <Ticket done={done} minutes={therapist.session_minutes} modality={chosen} clinic={name} contact={context.contact ?? null} />
            ) : !therapist ? (
              <div className="bk-panel is-empty">
                <p className="bk-state">Escolha com quem você quer marcar para ver os horários.</p>
              </div>
            ) : step === "interest" ? (
              <InterestForm base={base} therapist={therapist} modality={therapist.modalities.length > 1 ? null : chosen} onBack={() => go("pick")} onDone={() => go("waiting")} />
            ) : step === "waiting" ? (
              <div className="bk-panel is-empty">
                <div className="bk-state" role="status">
                  <p>Pedido de aviso registrado para {therapist.name}.</p>
                  <button type="button" className="bk-link" onClick={() => go("pick")}>
                    Voltar aos horários
                  </button>
                </div>
              </div>
            ) : step === "form" ? (
              <RequestForm
                base={base}
                therapist={therapist}
                rules={context}
                slot={slot}
                form={form}
                onForm={setForm}
                modality={chosen}
                onModality={setModality}
                onBack={() => go("pick")}
                onTaken={(message) => {
                  setSlot("");
                  setNotice(message);
                  go("pick");
                }}
                onDone={(result) => {
                  setDone(result);
                  setForm(EMPTY_FORM);
                  go("done");
                }}
              />
            ) : (
              <SlotPicker
                key={therapist.id}
                base={base}
                therapist={therapist}
                slot={slot}
                notice={notice}
                modality={chosen}
                onModality={setModality}
                onSlot={(value) => {
                  setSlot(value);
                  setNotice("");
                }}
                onContinue={() => go("form")}
                onInterest={() => go("interest")}
              />
            )}
          </div>
        </div>
        {!closed && context?.faq?.length && step !== "done" ? <Faq items={context.faq} /> : null}
      </main>

      <footer className="bk-wrap">
        <div className="bk-foot">
          {context?.contact?.address ? (
            <a className="bk-place" href={mapsUrl(context.contact.address)} target="_blank" rel="noopener noreferrer">
              <MapPin className="size-4" aria-hidden="true" />
              {context.contact.address}
              <span className="sr-only"> (abre o mapa em outra aba)</span>
            </a>
          ) : null}
          <span>Seus dados vão só para a clínica, para combinar o atendimento.</span>
          <span>Feito com Elo</span>
        </div>
      </footer>
    </div>
  );
}

function SlotPicker({
  base,
  therapist,
  slot,
  notice,
  modality,
  onModality,
  onSlot,
  onContinue,
  onInterest,
}: {
  base: string;
  therapist: PublicTherapist;
  slot: string;
  notice: string;
  modality: Modality;
  onModality: (modality: Modality) => void;
  onSlot: (slot: string) => void;
  onContinue: () => void;
  onInterest: () => void;
}) {
  const today = useMemo(() => isoDate(new Date()), []);
  const [weekStart, setWeekStart] = useState(today);
  const [days, setDays] = useState<Record<string, string[]> | null>(null);
  const [upcoming, setUpcoming] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Ao voltar do formulário, reabre na semana e no dia do horário escolhido.
  const kept = useRef(slot);

  // Só troca o estado quando a resposta chega; o "carregando" é ligado por quem pede.
  useEffect(() => {
    const controller = new AbortController();
    const wanted = kept.current ? isoDate(new Date(kept.current)) : "";
    if (wanted && wanted > addDays(weekStart, 6)) {
      setWeekStart(addDays(weekStart, 7));
      return;
    }
    kept.current = "";
    fetch(`${base}/${therapist.id}/slots/?start=${weekStart}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("error");
        const data = (await response.json()) as { days: Record<string, string[]>; next?: string | null };
        setFailed(false);
        setDays(data.days);
        setUpcoming(data.next ?? null);
        setDay((current) => [wanted, current].find((key) => key && data.days[key]?.length) ?? Object.keys(data.days)[0] ?? "");
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") setFailed(true);
      });
    return () => controller.abort();
  }, [base, therapist.id, weekStart, attempt]);

  function turn(step: number) {
    setDays(null);
    setFailed(false);
    onSlot("");
    setWeekStart((value) => addDays(value, step));
  }

  const slots = days?.[day] ?? [];
  const empty = days !== null && Object.keys(days).length === 0;

  return (
    <section className="bk-panel" aria-label="Escolha o horário">
      {notice ? (
        <p role="alert" className="bk-error">
          {notice}
        </p>
      ) : null}
      <div className="bk-head">
        <h2 aria-live="polite">{weekLabel(weekStart)}</h2>
        <div className="bk-arrows">
          <button type="button" aria-label="Semana anterior" disabled={weekStart <= today} onClick={() => turn(-7)}>
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Próxima semana" onClick={() => turn(7)}>
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {therapist.modalities.length > 1 ? (
        <div className="bk-choice bk-modality" role="radiogroup" aria-label="Como você quer ser atendido">
          {therapist.modalities.map((value) => (
            <button key={value} type="button" role="radio" aria-checked={modality === value} onClick={() => onModality(value)}>
              {MODALITY_LABEL[value]}
            </button>
          ))}
        </div>
      ) : null}
      <div className="bk-week" role="group" aria-label="Dias da semana">
        {weekOf(weekStart).map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={day === item.key && slots.length > 0}
            aria-label={`${dayFormat.format(new Date(`${item.key}T12:00:00`))}${days && !days[item.key]?.length ? ", sem horários" : ""}`}
            disabled={!days?.[item.key]?.length}
            onClick={() => {
              setDay(item.key);
              onSlot("");
            }}
          >
            <small>{item.short}</small>
            <b>{item.number}</b>
          </button>
        ))}
      </div>

      {failed ? (
        <div className="bk-state" role="alert">
          <p>Não foi possível buscar os horários.</p>
          <button
            type="button"
            className="bk-link"
            onClick={() => {
              setFailed(false);
              setDays(null);
              setAttempt((value) => value + 1);
            }}
          >
            Tentar de novo
          </button>
        </div>
      ) : !days ? (
        <p className="bk-state" role="status">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Buscando horários…
        </p>
      ) : empty ? (
        <div className="bk-state">
          <p>Sem horários livres nesta semana.</p>
          {upcoming ? (
            <button
              type="button"
              className="bk-btn"
              onClick={() => {
                kept.current = upcoming;
                setDays(null);
                onSlot(upcoming);
                setWeekStart(isoDate(new Date(upcoming)));
              }}
            >
              Próximo: {nextLabel.format(new Date(upcoming))}
            </button>
          ) : (
            <p>Nenhum horário aberto nas próximas semanas.</p>
          )}
          <button type="button" className="bk-link" onClick={onInterest}>
            Avise-me quando abrir vaga
          </button>
        </div>
      ) : (
        byPeriod(slots).map((period) => (
          <div key={period.name} className="bk-period" role="radiogroup" aria-label={period.name}>
            <p>{period.name}</p>
            {balancedRows(period.slots, 4).map((row) => (
              <div key={row[0]} className="bk-choice">
                {row.map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={slot === value} onClick={() => onSlot(value)}>
                    {hourFormat.format(new Date(value))}
                  </button>
                ))}
              </div>
            ))}
          </div>
        ))
      )}
      <button type="button" className="bk-btn" disabled={!slot || !days} onClick={onContinue}>
        {slot ? "Continuar" : "Escolha um horário"}
      </button>
      {days && !empty ? (
        <button type="button" className="bk-link bk-center" onClick={onInterest}>
          Nenhum horário serve? Avise-me quando abrir vaga
        </button>
      ) : null}
    </section>
  );
}

function RequestForm({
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
  rules: Context;
  slot: string;
  form: typeof EMPTY_FORM;
  onForm: React.Dispatch<React.SetStateAction<typeof EMPTY_FORM>>;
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
  const set = (patch: Partial<typeof EMPTY_FORM>) => onForm((current) => ({ ...current, ...patch }));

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

/** Nome, título, registro, temas e valor. A foto só aparece quando o profissional escolhe mostrar. */
function PersonText({ base, person }: { base: string; person: PublicTherapist }) {
  const facts = [person.title, person.council].filter(Boolean).join(" · ");
  const details = [
    `Sessão de ${person.session_minutes} minutos${person.price ? `, ${money.format(Number(person.price))}` : ""}.`,
    person.specialties.length ? person.specialties.join(", ") + "." : "",
    person.intro,
  ].filter(Boolean);
  return (
    <>
      {person.has_photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="bk-avatar" src={`${base}/${person.id}/photo/`} alt="" />
      ) : null}
      <span>
        <b>{person.name}</b>
        {facts ? <small className="bk-facts">{facts}</small> : null}
        <small>{details.join(" ")}</small>
      </span>
    </>
  );
}

function Faq({ items }: { items: Array<{ question: string; answer: string }> }) {
  return (
    <section className="bk-faq" aria-labelledby="bk-faq-title">
      <h2 id="bk-faq-title">Perguntas frequentes</h2>
      <div>
        {items.map((item) => (
          <details key={item.question}>
            <summary>{item.question}</summary>
            <p>{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

const PERIODS = [
  ["any", "Qualquer"],
  ["morning", "Manhã"],
  ["afternoon", "Tarde"],
  ["evening", "Noite"],
] as const;

/** Sem horário que sirva: deixa o contato e recebe um e-mail quando abrir vaga. */
function InterestForm({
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

/** WhatsApp quando o número é de celular; senão, ligação. */
function ContactLink({ phone }: { phone: string }) {
  const whatsapp = whatsappUrl(phone);
  const call = phoneUrl(phone);
  if (!whatsapp && !call) return null;
  return (
    <a
      className="bk-pill"
      href={whatsapp || call}
      {...(whatsapp ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {whatsapp ? <MessageCircle className="size-4" aria-hidden="true" /> : <Phone className="size-4" aria-hidden="true" />}
      <span className="bk-pill-text">{whatsapp ? "WhatsApp" : "Ligar"}</span> {phoneLabel(phone)}
      {whatsapp ? <span className="sr-only"> (abre em outra aba)</span> : null}
    </a>
  );
}

function Ticket({
  done,
  minutes,
  modality,
  clinic,
  contact,
}: {
  done: Done;
  minutes: number;
  modality: Modality;
  clinic: string;
  contact: ClinicContact | null;
}) {
  const start = new Date(done.start);
  const inPerson = modality === "in_person";
  const event = {
    start: done.start,
    minutes,
    title: `${done.status === "confirmed" ? "Sessão" : "Sessão (a confirmar)"} com ${done.therapist}`,
    location: inPerson ? (contact?.address ?? "") : "Online",
    details: `${clinic}. Para mudar ou cancelar, fale com a clínica.`,
  };
  const whatsapp = contact ? whatsappUrl(contact.phone) || phoneUrl(contact.phone) : "";

  function download() {
    const blob = new Blob([icsFile(event, `${crypto.randomUUID()}@elo`)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sessao.ics";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="bk-ticket" role="status" aria-label="Resumo">
      <p className="bk-ticket-day" aria-hidden="true">
        {start.getDate()}
      </p>
      <dl>
        <div>
          <dt>Dia</dt>
          <dd>{dayFormat.format(start)}</dd>
        </div>
        <div>
          <dt>Horário</dt>
          <dd>
            {hourFormat.format(start)}, {minutes} minutos
          </dd>
        </div>
        <div>
          <dt>Com</dt>
          <dd>{done.therapist}</dd>
        </div>
        <div>
          <dt>{inPerson && contact?.address ? "Onde" : "Como"}</dt>
          <dd>
            {inPerson && contact?.address ? (
              <a href={mapsUrl(contact.address)} target="_blank" rel="noopener noreferrer">
                {contact.address}
                <span className="sr-only"> (abre o mapa em outra aba)</span>
              </a>
            ) : (
              MODALITY_LABEL[modality]
            )}
          </dd>
        </div>
        <div>
          <dt>Para mudar</dt>
          <dd>
            {whatsapp ? (
              <a href={whatsapp} {...(whatsapp.startsWith("https") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                Fale com {clinic}
              </a>
            ) : (
              `Fale com ${clinic}`
            )}
          </dd>
        </div>
      </dl>
      <div className="bk-ticket-actions">
        <a className="bk-ticket-btn" href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer">
          <CalendarPlus className="size-4" aria-hidden="true" /> Google Agenda
          <span className="sr-only"> (abre em outra aba)</span>
        </a>
        <button type="button" className="bk-ticket-btn" onClick={download}>
          <Download className="size-4" aria-hidden="true" /> Apple e Outlook
        </button>
      </div>
    </section>
  );
}
