"use client";

import { CalendarPlus, Download } from "lucide-react";

import { type ClinicContact, googleCalendarUrl, icsFile, mapsUrl, phoneUrl, whatsappUrl } from "./booking-contact";
import { dayFormat, type Done, hourFormat, MODALITY_LABEL, type Modality } from "./booking-shared";

/** Resumo do horário marcado, com atalhos para a agenda do celular. */
export function Ticket({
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
