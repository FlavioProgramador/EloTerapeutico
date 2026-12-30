"use client";

import { type FormEvent, useId, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

import { addDays, spokenHour, weekLabel } from "@/features/agenda/public/booking-view";
import { fieldControlClass } from "@/lib/form-styles";
import { cn, todayISO } from "@/lib/utils";

import { slotsByDay } from "./portal-slots";

export interface PortalBookingOffer {
  therapist: string;
  minutes: number;
  modalities: string[];
  confirms_alone: boolean;
}

interface Week {
  start: string;
  last_day: string;
  slots: string[];
  next: string | null;
}

const MODALITY: Record<string, string> = { online: "Online", in_person: "Presencial" };

type Post = (op: "slots" | "book", body: object) => Promise<{ data?: unknown; error?: string }>;

/** Escolher um horário livre de quem já atende o paciente, sem preencher dados. */
export function PortalBooking({ offer, post, onBooked }: { offer: PortalBookingOffer; post: Post; onBooked: () => Promise<void> }) {
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState<Week | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [dayKey, setDayKey] = useState("");
  const [slot, setSlot] = useState("");
  const [modality, setModality] = useState(offer.modalities[0] ?? "");
  const [message, setMessage] = useState("");
  const today = todayISO();
  const days = slotsByDay(week?.slots ?? []);
  const day = days.find((item) => item.key === dayKey) ?? days[0];

  async function show(start: string) {
    setLoading(true);
    setSlot("");
    const result = await post("slots", { start });
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return false;
    }
    setWeek(result.data as Week);
    return true;
  }

  async function start() {
    setOpen(true);
    setDone("");
    setError("");
    await show(today);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError("");
    const result = await post("book", { start: slot, modality, message });
    if (result.error) {
      // O horário pode ter sido ocupado: mostra a semana como está agora.
      await show(week?.start ?? today);
      setError(result.error);
    } else {
      const { status } = result.data as { status: string };
      setOpen(false);
      setMessage("");
      setSlot("");
      setDone(status === "confirmed" ? "Sessão marcada." : "Pedido enviado. A clínica responde por e-mail e por aqui.");
      await onBooked();
    }
    setSending(false);
  }

  if (!open) {
    return (
      <li className="flex flex-wrap items-center gap-3 rounded-xl bg-background/60 px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Com {offer.therapist}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{offer.minutes} minutos</p>
          {done ? <p role="status" className="mt-1 text-[13px] text-success">{done}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => void start()}
          className="inline-flex h-10 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:opacity-90"
        >
          Marcar sessão
        </button>
      </li>
    );
  }

  return (
    <li className="rounded-xl bg-background/60 px-3.5 py-3.5">
      <form onSubmit={submit} className="grid gap-4">
        <div className="flex items-center justify-between gap-2">
          <WeekButton label="Semana anterior" disabled={loading || !week || week.start <= today} onClick={() => week && void show(addDays(week.start, -7))}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </WeekButton>
          <p aria-live="polite" className="text-sm font-medium">{week ? weekLabel(week.start) : "Buscando horários"}</p>
          <WeekButton label="Próxima semana" disabled={loading || !week || addDays(week.start, 7) > week.last_day} onClick={() => week && void show(addDays(week.start, 7))}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </WeekButton>
        </div>

        {loading ? (
          <div className="h-32 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="Buscando horários" />
        ) : days.length ? (
          <div className="grid gap-4">
            <div role="group" aria-label="Dia" className="flex flex-wrap gap-2">
              {days.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-label={item.label}
                  aria-pressed={day?.key === item.key}
                  onClick={() => {
                    setDayKey(item.key);
                    setSlot("");
                  }}
                  className={cn(
                    "grid h-14 min-w-12 place-items-center content-center rounded-xl border px-2 text-xs transition",
                    day?.key === item.key ? "border-primary bg-primary-soft text-primary" : "border-border bg-card hover:bg-secondary",
                  )}
                >
                  {item.short}
                  <span className="text-base font-medium leading-tight">{item.number}</span>
                </button>
              ))}
            </div>
            {day ? (
              <div role="group" aria-label={`Horários de ${day.label}`}>
                <p className="text-[13px] font-medium">{day.label}</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {day.slots.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={slot === item}
                      onClick={() => setSlot(item)}
                      className={cn(
                        "h-10 min-w-16 rounded-full border px-3.5 text-sm tabular-nums transition",
                        slot === item ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-secondary",
                      )}
                    >
                      {spokenHour(item)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : week ? (
          <div className="py-4 text-center text-sm text-muted-foreground">
            <p>Nenhum horário livre nesta semana.</p>
            {week.next ? (
              <button type="button" onClick={() => void show(week.next as string)} className="mt-2 font-medium text-primary hover:underline">
                Ir para o próximo horário livre
              </button>
            ) : null}
          </div>
        ) : null}

        {slot ? (
          <>
            {offer.modalities.length > 1 ? (
              <div>
                <label htmlFor={`${ids}-modality`} className="text-[13px] font-medium">Como você prefere</label>
                <select id={`${ids}-modality`} value={modality} onChange={(event) => setModality(event.target.value)} className={cn("mt-1.5", fieldControlClass)}>
                  {offer.modalities.map((item) => (
                    <option key={item} value={item}>{MODALITY[item] ?? item}</option>
                  ))}
                </select>
              </div>
            ) : null}
            <div>
              <label htmlFor={`${ids}-message`} className="text-[13px] font-medium">
                Recado para a clínica <span className="font-normal text-muted-foreground">(opcional)</span>
              </label>
              <input id={`${ids}-message`} value={message} maxLength={300} onChange={(event) => setMessage(event.target.value)} className={cn("mt-1.5", fieldControlClass)} />
            </div>
          </>
        ) : null}

        {error ? <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={!slot || sending || loading}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
          >
            {sending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            {offer.confirms_alone ? "Marcar este horário" : "Pedir este horário"}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="text-[13px] font-medium text-primary hover:underline">
            Agora não
          </button>
        </div>
      </form>
    </li>
  );
}

function WeekButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid size-10 place-items-center rounded-full border border-border hover:bg-secondary disabled:opacity-40">
      {children}
    </button>
  );
}
