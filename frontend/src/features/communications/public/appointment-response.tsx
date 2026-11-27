"use client";

import { useState } from "react";
import {
  ArrowLeft,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  CheckCircle2,
  Clock3,
  Loader2,
  MapPin,
  UserRound,
  Video,
} from "lucide-react";

import { fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

export type AppointmentAction = "confirm" | "cancel-request" | "reschedule-request";
export type PatientResponse = "" | "confirmed" | "cancel_requested" | "reschedule_requested";

export interface PublicAppointment {
  start_time: string;
  end_time: string;
  modality: string;
  modality_display: string;
  therapist_name: string;
  patient_first_name: string;
  status: string;
  response: PatientResponse;
  response_at: string | null;
  can_respond: boolean;
  actions: AppointmentAction[];
}

const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const NOTE_MAX = 300;

const OPTIONS: Record<AppointmentAction, { label: string; icon: typeof CalendarCheck; response: PatientResponse }> = {
  confirm: { label: "Confirmo minha presença", icon: CalendarCheck, response: "confirmed" },
  "reschedule-request": { label: "Preciso remarcar", icon: CalendarClock, response: "reschedule_requested" },
  "cancel-request": { label: "Não vou poder ir", icon: CalendarX, response: "cancel_requested" },
};

const ORDER: AppointmentAction[] = ["confirm", "reschedule-request", "cancel-request"];

const RESULT: Record<Exclude<PatientResponse, "">, { title: string; text: (when: string) => string; tone: string }> = {
  confirmed: {
    title: "Presença confirmada",
    text: (when) => `Obrigado! Esperamos você ${when}.`,
    tone: "bg-success-soft text-success",
  },
  reschedule_requested: {
    title: "Pedido de remarcação enviado",
    text: () => "A equipe vai falar com você para combinar um novo horário.",
    tone: "bg-warning-soft text-warning",
  },
  cancel_requested: {
    title: "Aviso enviado",
    text: () => "Obrigado por avisar. A equipe já sabe que você não poderá ir.",
    tone: "bg-secondary text-foreground",
  },
};

function sentenceCase(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Resposta do paciente ao lembrete. Só dados administrativos da sessão:
 * dia, horário, profissional e modalidade. Nada clínico.
 */
export function AppointmentResponse({
  appointment,
  submitting,
  onRespond,
}: {
  appointment: PublicAppointment;
  submitting: boolean;
  onRespond: (action: AppointmentAction, note: string) => Promise<boolean>;
}) {
  const [response, setResponse] = useState<PatientResponse>(appointment.response);
  const [changing, setChanging] = useState(!appointment.response);
  const [pending, setPending] = useState<AppointmentAction | null>(null);
  const [note, setNote] = useState("");

  const start = new Date(appointment.start_time);
  const end = new Date(appointment.end_time);
  const when = `${dayFormat.format(start)}, às ${timeFormat.format(start)}`;
  const online = appointment.modality === "online";
  const reusable = appointment.actions.length > 1;

  async function send(action: AppointmentAction) {
    const ok = await onRespond(action, action === "confirm" ? "" : note);
    if (ok) {
      setResponse(OPTIONS[action].response);
      setChanging(false);
      setPending(null);
      setNote("");
    }
  }

  return (
    <div className="mt-2">
      <h1 className="text-center text-[clamp(24px,5vw,30px)] font-medium leading-tight tracking-[-0.03em] [text-wrap:balance]">
        {appointment.patient_first_name ? `${appointment.patient_first_name}, sua` : "Sua"} sessão está marcada
      </h1>

      <dl className="mt-6 overflow-hidden rounded-2xl border border-border bg-background/50 text-sm">
        <Row icon={CalendarCheck} label="Dia">
          {sentenceCase(dayFormat.format(start))}
        </Row>
        <Row icon={Clock3} label="Horário">
          {timeFormat.format(start)} às {timeFormat.format(end)}
        </Row>
        {appointment.therapist_name && (
          <Row icon={UserRound} label="Com">
            {appointment.therapist_name}
          </Row>
        )}
        <Row icon={online ? Video : MapPin} label="Como">
          {appointment.modality_display}
          {online && <span className="block text-xs text-muted-foreground">O link da chamada chega antes da sessão.</span>}
        </Row>
      </dl>

      {!appointment.can_respond ? (
        <p className="mt-6 rounded-xl bg-secondary px-4 py-3 text-center text-[13.5px] text-muted-foreground">
          Esta sessão não recebe mais respostas por aqui. Se precisar, fale com a clínica.
        </p>
      ) : response && !changing ? (
        <div className="mt-6 text-center" role="status">
          <span className={cn("mx-auto grid size-12 place-items-center rounded-2xl", RESULT[response].tone)}>
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <h2 className="mt-3 text-lg font-medium">{RESULT[response].title}</h2>
          <p className="mx-auto mt-1 max-w-[40ch] text-[14px] text-muted-foreground">{RESULT[response].text(when)}</p>
          {reusable && (
            <button
              type="button"
              onClick={() => setChanging(true)}
              className="mt-4 text-[13.5px] font-medium text-primary hover:underline"
            >
              Mudar minha resposta
            </button>
          )}
        </div>
      ) : pending && pending !== "confirm" ? (
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setPending(null)}
            className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Voltar
          </button>
          <label htmlFor="patient-note" className="mt-3 block text-[14px] font-medium">
            {pending === "reschedule-request"
              ? "Quer sugerir dias ou horários melhores?"
              : "Quer deixar um recado para a clínica?"}
            <span className="ml-1 font-normal text-muted-foreground">(opcional)</span>
          </label>
          <textarea
            id="patient-note"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(event) => setNote(event.target.value)}
            placeholder={pending === "reschedule-request" ? "Ex.: terças ou quintas depois das 18h" : "Ex.: imprevisto no trabalho"}
            className={cn(fieldTextareaClass, "mt-2 min-h-24")}
            aria-describedby="patient-note-hint"
          />
          <p id="patient-note-hint" className="mt-1 text-right text-xs text-muted-foreground">
            {note.length}/{NOTE_MAX} · não escreva informações de saúde aqui
          </p>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void send(pending)}
            className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {pending === "reschedule-request" ? "Enviar pedido de remarcação" : "Avisar que não vou"}
          </button>
        </div>
      ) : (
        <div className="mt-6 grid gap-2.5">
          {response && (
            <p className="text-center text-[13px] text-muted-foreground">
              Sua resposta atual: <strong className="font-medium text-foreground">{RESULT[response].title.toLowerCase()}</strong>.
            </p>
          )}
          {ORDER.filter((action) => appointment.actions.includes(action)).map((action, index) => {
            const { label, icon: Icon } = OPTIONS[action];
            const primary = action === "confirm" || (index === 0 && !appointment.actions.includes("confirm"));
            return (
              <button
                key={action}
                type="button"
                disabled={submitting}
                onClick={() => (action === "confirm" ? void send(action) : setPending(action))}
                className={cn(
                  "inline-flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-medium transition disabled:opacity-60",
                  primary
                    ? "bg-foreground text-background hover:opacity-90"
                    : "border border-border bg-card hover:bg-secondary",
                )}
              >
                {submitting && action === "confirm" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Icon className="h-4 w-4" aria-hidden="true" />
                )}
                {label}
              </button>
            );
          })}
          {response && (
            <button
              type="button"
              onClick={() => setChanging(false)}
              className="mt-1 text-[13px] text-muted-foreground hover:text-foreground"
            >
              Manter como está
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Clock3;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 font-medium">{children}</dd>
    </div>
  );
}
