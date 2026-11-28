"use client";

import { useState } from "react";
import { Check, Copy, Mail, MessageCircle, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

import {
  describePreferences,
  useOfferSlot,
  useWaitlistMatches,
  type OfferResult,
  type OpenSlot,
  type WaitlistEntry,
} from "../hooks/use-waitlist";

const when = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const since = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });

function waitingFor(createdAt: string) {
  const days = Math.round((new Date(createdAt).getTime() - Date.now()) / 86_400_000);
  return days === 0 ? "entrou hoje" : `entrou ${since.format(days, "day")}`;
}

function whatsappHref(phone: string, link: string, slotLabel: string) {
  const digits = phone.replace(/\D/g, "");
  const number = digits.length <= 11 ? `55${digits}` : digits;
  const text = `Olá! Abriu um horário ${slotLabel} e você está na nossa lista de espera. Para ficar com a vaga, confirme por aqui: ${link}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/** Horário vago: mostra quem da lista combina e oferece a vaga com um clique. */
export function FillSlotModal({ slot, onClose }: { slot: OpenSlot | null; onClose: () => void }) {
  if (!slot) return null;
  return <FillSlot key={slot.start_time} slot={slot} onClose={onClose} />;
}

function FillSlot({ slot, onClose }: { slot: OpenSlot; onClose: () => void }) {
  const matches = useWaitlistMatches(slot);
  const offer = useOfferSlot();
  const [offers, setOffers] = useState<Record<number, OfferResult>>({});
  const [offering, setOffering] = useState<number | null>(null);
  const slotLabel = when.format(new Date(slot.start_time));

  function send(entry: WaitlistEntry) {
    setOffering(entry.id);
    offer.mutate(
      { entryId: entry.id, slot },
      {
        onSuccess: (result) => {
          setOffers((current) => ({ ...current, [entry.id]: result }));
          toast.success(result.email_sent ? "Vaga oferecida por e-mail" : "Link da vaga pronto para enviar");
        },
        onSettled: () => setOffering(null),
      },
    );
  }

  const list = matches.data ?? [];
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Encaixar da lista de espera"
      description={`Horário livre: ${slotLabel}`}
      className="max-w-xl"
    >
      {matches.isLoading ? (
        <div className="grid gap-2" aria-busy="true" aria-label="Procurando quem combina">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-16 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : matches.isError ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          Não foi possível consultar a lista de espera. Tente de novo.
        </p>
      ) : list.length === 0 ? (
        <div className="grid place-items-center gap-2 py-8 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-muted-foreground">
            <UsersRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="font-medium">Ninguém da lista combina com este horário</p>
          <p className="max-w-[40ch] text-sm text-muted-foreground">
            Confira os dias, o turno e o profissional que cada pessoa pediu na aba Lista de espera.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="text-[13px] text-muted-foreground">
            {list.length === 1 ? "1 pessoa combina" : `${list.length} pessoas combinam`}, na ordem em que entraram na lista.
            Você pode oferecer para mais de uma: fica com a vaga quem confirmar primeiro.
          </p>
          <ul className="grid gap-2">
            {list.map((entry, index) => {
              const result = offers[entry.id];
              return (
                <li key={entry.id} className={cn("rounded-xl border p-3.5", result ? "border-success/35 bg-success-soft/30" : "border-border")}>
                  <div className="flex items-start gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-mono text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{entry.patient_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {describePreferences(entry)} · {waitingFor(entry.created_at)}
                      </p>
                      {entry.notes ? <p className="mt-1 text-xs text-muted-foreground">“{entry.notes}”</p> : null}
                    </div>
                    {!result && (
                      <Button size="sm" onClick={() => send(entry)} isLoading={offering === entry.id} disabled={offering !== null}>
                        Oferecer vaga
                      </Button>
                    )}
                  </div>
                  {result && <OfferSent result={result} slotLabel={slotLabel} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Modal>
  );
}

function OfferSent({ result, slotLabel }: { result: OfferResult; slotLabel: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  }
  return (
    <div className="mt-3 grid gap-2 border-t border-success/25 pt-3 text-sm">
      <p className="inline-flex items-center gap-1.5 text-[13px]">
        {result.email_sent ? (
          <>
            <Mail className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Enviado por e-mail. Se quiser, mande também
            pelo WhatsApp.
          </>
        ) : (
          <>Sem e-mail enviado: mande o link pelo WhatsApp ou copie.</>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {result.patient_phone ? (
          <a
            href={whatsappHref(result.patient_phone, result.link, slotLabel)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3 text-xs font-medium text-background hover:opacity-90"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> Abrir WhatsApp
          </a>
        ) : null}
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium hover:bg-secondary"
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          {copied ? "Copiado" : "Copiar link"}
        </button>
      </div>
    </div>
  );
}
