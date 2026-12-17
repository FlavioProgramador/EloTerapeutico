"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

import { addDays, balancedRows, byPeriod, isoDate, weekLabel, weekOf } from "./booking-view";
import { dayFormat, hourFormat, MODALITY_LABEL, type Modality, nextLabel, type PublicTherapist } from "./booking-shared";

/** Semana, dia e horário livres do profissional, com atalho para o próximo horário. */
export function SlotPicker({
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
