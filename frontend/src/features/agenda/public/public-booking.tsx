"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";

import { landingSans, landingSerif } from "@/features/landing/fonts";

import "./booking.css";
import { brandStyle } from "./booking-brand";
import { mapsUrl } from "./booking-contact";
import { ContactLink, Faq, PersonText } from "./booking-parts";
import { API_URL, type BookingContext, type Done, EMPTY_FORM, type Modality, type Step } from "./booking-shared";
import { Ticket } from "./booking-ticket";
import { headline, monogram } from "./booking-view";
import { InterestForm } from "./interest-form";
import { RequestForm } from "./request-form";
import { SlotPicker } from "./slot-picker";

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
  const [context, setContext] = useState<BookingContext | null>(null);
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
        const data = (await response.json()) as BookingContext;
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
