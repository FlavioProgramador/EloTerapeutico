"use client";

import { MessageCircle, Phone } from "lucide-react";

import { phoneLabel, phoneUrl, whatsappUrl } from "./booking-contact";
import { money, type PublicTherapist } from "./booking-shared";

/** Nome, título, registro, temas e valor. A foto só aparece quando o profissional escolhe mostrar. */
export function PersonText({ base, person }: { base: string; person: PublicTherapist }) {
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

export function Faq({ items }: { items: Array<{ question: string; answer: string }> }) {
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

/** WhatsApp quando o número é de celular; senão, ligação. */
export function ContactLink({ phone }: { phone: string }) {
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
