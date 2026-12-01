"use client";

import { useState } from "react";
import { CalendarCheck, CalendarX, CheckCircle2, Clock3, Loader2, MapPin, UserRound, Video } from "lucide-react";

import { cn } from "@/lib/utils";

export type OfferStatus = "pending" | "accepted" | "declined" | "taken" | "cancelled" | "expired";

export interface PublicOffer {
  start_time: string;
  end_time: string;
  modality: string;
  modality_display: string;
  therapist_name: string;
  patient_first_name: string;
  status: OfferStatus;
  can_respond: boolean;
}

const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

const RESULT: Record<Exclude<OfferStatus, "pending">, { title: string; text: string; tone: string; Icon: typeof CheckCircle2 }> = {
  accepted: {
    title: "Horário garantido",
    text: "Sua sessão já está na agenda, confirmada. Até lá!",
    tone: "bg-success-soft text-success",
    Icon: CheckCircle2,
  },
  declined: {
    title: "Tudo bem",
    text: "Você continua na lista de espera e avisamos quando abrir outro horário.",
    tone: "bg-secondary text-foreground",
    Icon: CheckCircle2,
  },
  taken: {
    title: "Esse horário já foi preenchido",
    text: "Outra pessoa confirmou antes. Você continua na lista e avisamos no próximo horário que combinar com você.",
    tone: "bg-warning-soft text-warning",
    Icon: Clock3,
  },
  cancelled: {
    title: "Esta oferta foi cancelada",
    text: "Fale com a clínica se ainda quiser um horário.",
    tone: "bg-secondary text-muted-foreground",
    Icon: CalendarX,
  },
  expired: {
    title: "Esta oferta expirou",
    text: "Você continua na lista de espera.",
    tone: "bg-secondary text-muted-foreground",
    Icon: Clock3,
  },
};

function sentenceCase(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Vaga oferecida pela lista de espera: aceitar fica com o horário, primeiro que confirmar. */
export function WaitlistOffer({
  offer,
  submitting,
  onRespond,
}: {
  offer: PublicOffer;
  submitting: boolean;
  onRespond: (action: "accept-offer" | "decline-offer") => Promise<OfferStatus | null>;
}) {
  const [status, setStatus] = useState<OfferStatus>(offer.status);
  const [pending, setPending] = useState<"accept-offer" | "decline-offer" | null>(null);
  const start = new Date(offer.start_time);
  const end = new Date(offer.end_time);
  const online = offer.modality === "online";
  const open = status === "pending" && offer.can_respond;

  async function send(action: "accept-offer" | "decline-offer") {
    setPending(action);
    const next = await onRespond(action);
    if (next) setStatus(next);
    setPending(null);
  }

  const result = status !== "pending" ? RESULT[status] : !offer.can_respond ? RESULT.expired : null;

  return (
    <div className="mt-2">
      <h1 className="text-center text-[clamp(24px,5vw,30px)] font-medium leading-tight tracking-[-0.03em] [text-wrap:balance]">
        {offer.patient_first_name ? `${offer.patient_first_name}, abriu` : "Abriu"} um horário para você
      </h1>
      <p className="mx-auto mt-2 max-w-[40ch] text-center text-[14px] text-muted-foreground">
        Você estava na lista de espera. A vaga é de quem confirmar primeiro.
      </p>

      <dl className="mt-6 overflow-hidden rounded-2xl border border-border bg-background/50 text-sm">
        <Row icon={CalendarCheck} label="Dia">
          {sentenceCase(dayFormat.format(start))}
        </Row>
        <Row icon={Clock3} label="Horário">
          {timeFormat.format(start)} às {timeFormat.format(end)}
        </Row>
        {offer.therapist_name && (
          <Row icon={UserRound} label="Com">
            {offer.therapist_name}
          </Row>
        )}
        <Row icon={online ? Video : MapPin} label="Como">
          {offer.modality_display}
        </Row>
      </dl>

      {open ? (
        <div className="mt-6 grid gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void send("accept-offer")}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-60"
          >
            {pending === "accept-offer" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />
            )}
            Quero este horário
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void send("decline-offer")}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-card text-[15px] font-medium transition hover:bg-secondary disabled:opacity-60"
          >
            {pending === "decline-offer" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CalendarX className="h-4 w-4" aria-hidden="true" />
            )}
            Não posso neste horário
          </button>
        </div>
      ) : result ? (
        <div className="mt-6 text-center" role="status">
          <span className={cn("mx-auto grid size-12 place-items-center rounded-2xl", result.tone)}>
            <result.Icon className="h-6 w-6" aria-hidden="true" />
          </span>
          <h2 className="mt-3 text-lg font-medium">{result.title}</h2>
          <p className="mx-auto mt-1 max-w-[40ch] text-[14px] text-muted-foreground">{result.text}</p>
        </div>
      ) : null}
    </div>
  );
}

function Row({ icon: Icon, label, children }: { icon: typeof Clock3; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 font-medium">{children}</dd>
    </div>
  );
}
