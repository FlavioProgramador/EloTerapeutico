"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Gauge, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

interface Band {
  min: number;
  max: number;
  label: string;
}

interface ScaleDefinition {
  key: string;
  name: string;
  short_name: string;
  max_score: number;
  bands: Band[];
  description: string;
  intro: string;
  options: string[];
  items: Array<{ id: string; label: string }>;
}

interface ScaleSeries {
  key: string;
  short_name: string;
  name: string;
  max_score: number;
  bands: Band[];
  points: Array<{ submission_id: number; date: string; score: number; band: string; needs_attention: boolean }>;
}

const KEYS = {
  definitions: ["forms", "scales"] as const,
  history: (patientId: number) => ["forms", "scales", "history", patientId] as const,
};

const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
const fullDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric" });

// Tons das faixas: do mais leve ao mais intenso, discretos atrás da linha.
const BAND_TONES = [
  "hsl(var(--success) / 0.08)",
  "hsl(var(--info) / 0.08)",
  "hsl(var(--warning) / 0.10)",
  "hsl(var(--warning) / 0.16)",
  "hsl(var(--danger) / 0.12)",
];

/** Escalas padronizadas no prontuário: evolução da pontuação e aplicação assistida. */
export function ScalesPanel({ patientId }: { patientId: number }) {
  const definitions = useQuery({
    queryKey: KEYS.definitions,
    queryFn: async () => (await api.get<{ scales: ScaleDefinition[] }>("forms/scales/")).data.scales,
    staleTime: 60 * 60_000,
  });
  const history = useQuery({
    queryKey: KEYS.history(patientId),
    queryFn: async () =>
      (await api.get<{ scales: ScaleSeries[] }>(`forms/scales/history/?patient=${patientId}`)).data.scales,
    enabled: patientId > 0,
  });
  const [applying, setApplying] = useState<ScaleDefinition | null>(null);

  // Sem acesso clínico, o backend responde 403: a seção simplesmente não aparece.
  if (history.isError && (history.error as { response?: { status?: number } })?.response?.status === 403) {
    return null;
  }

  return (
    <section aria-labelledby="scales-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="scales-title" className="inline-flex items-center gap-2 text-sm font-semibold">
            <Gauge className="h-4 w-4 text-primary" aria-hidden="true" /> Escalas padronizadas
          </h3>
          <p className="mt-0.5 max-w-[60ch] text-xs text-muted-foreground">
            O sistema só soma os pontos e mostra a faixa de referência do instrumento. A interpretação é sua.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(definitions.data ?? []).map((scale) => (
            <Button
              key={scale.key}
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setApplying(scale)}
            >
              Aplicar {scale.short_name}
            </Button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        {history.isLoading ? (
          <div className="h-40 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="Carregando escalas" />
        ) : history.isError ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            Não foi possível carregar as escalas.{" "}
            <button type="button" className="font-medium underline" onClick={() => history.refetch()}>
              Tentar de novo
            </button>
          </p>
        ) : (history.data ?? []).length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            Nenhuma escala respondida ainda. Aplique aqui no atendimento ou envie como formulário para o paciente
            responder pelo link.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {(history.data ?? []).map((series) => (
              <ScaleChart key={series.key} series={series} />
            ))}
          </div>
        )}
      </div>

      {applying ? <ApplyModal patientId={patientId} scale={applying} onClose={() => setApplying(null)} /> : null}
    </section>
  );
}

function ScaleChart({ series }: { series: ScaleSeries }) {
  const width = 320;
  const height = 150;
  const pad = { left: 26, right: 10, top: 10, bottom: 22 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const points = series.points;
  const x = (index: number) => pad.left + (points.length === 1 ? plotW / 2 : (index / (points.length - 1)) * plotW);
  const y = (score: number) => pad.top + plotH - (score / series.max_score) * plotH;
  const last = points[points.length - 1];
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(index)},${y(point.score)}`).join(" ");
  const summary = useMemo(
    () =>
      points
        .map((point) => `${fullDate.format(new Date(point.date))}: ${point.score} pontos (${point.band})`)
        .join("; "),
    [points],
  );

  return (
    <figure className="rounded-xl border border-border bg-background/60 p-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{series.short_name}</span>
        <span className="text-xs text-muted-foreground">
          Última: <strong className="font-semibold text-foreground">{last.score}</strong> de {series.max_score} ·{" "}
          {last.band}
          {last.needs_attention ? (
            <span className="ml-1.5 inline-flex items-center gap-1 text-danger">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> item que pede atenção
            </span>
          ) : null}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-auto w-full"
        role="img"
        aria-label={`Evolução do ${series.short_name}. ${summary}`}
      >
        {series.bands.map((band, index) => (
          <g key={band.label}>
            <rect
              x={pad.left}
              width={plotW}
              y={y(Math.min(band.max + 0.5, series.max_score))}
              height={y(Math.max(band.min - 0.5, 0)) - y(Math.min(band.max + 0.5, series.max_score))}
              fill={BAND_TONES[Math.min(index, BAND_TONES.length - 1)]}
            />
            <text x={pad.left - 4} y={y(band.min) - 1} textAnchor="end" className="fill-muted-foreground text-[8px]">
              {band.min}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="hsl(var(--primary))" strokeWidth={2} strokeLinejoin="round" />
        {points.map((point, index) => (
          <g key={point.submission_id}>
            <circle
              cx={x(index)}
              cy={y(point.score)}
              r={3.5}
              fill={point.needs_attention ? "hsl(var(--danger))" : "hsl(var(--primary))"}
            >
              <title>{`${fullDate.format(new Date(point.date))}: ${point.score} pontos (${point.band})`}</title>
            </circle>
            {index === 0 || index === points.length - 1 ? (
              <text
                x={x(index)}
                y={height - 6}
                textAnchor={points.length === 1 ? "middle" : index === 0 ? "start" : "end"}
                className="fill-muted-foreground text-[9px]"
              >
                {shortDate.format(new Date(point.date))}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Faixas: {series.bands.map((band) => `${band.label} ${band.min}–${band.max}`).join(" · ")}
      </p>
    </figure>
  );
}

function ApplyModal({ patientId, scale, onClose }: { patientId: number; scale: ScaleDefinition; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const complete = scale.items.every((item) => answers[item.id]);
  const apply = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ score: number; band: string; needs_attention: boolean }>("forms/scales/apply/", {
          patient: patientId,
          scale: scale.key,
          answers,
        })
      ).data,
    onSuccess: (result) => {
      toast.success(`${scale.short_name} registrado: ${result.score} pontos (${result.band}).`);
      if (result.needs_attention) toast.warning("Há uma resposta que pede atenção. Confira os itens marcados.");
      void queryClient.invalidateQueries({ queryKey: KEYS.history(patientId) });
      onClose();
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível registrar a escala.")),
  });

  // Portal no body: o prontuário tem ancestrais com transform, que prendem o position: fixed do modal.
  return createPortal(
    <Modal isOpen onClose={onClose} title={`Aplicar ${scale.short_name}`} description={scale.intro} className="max-w-2xl">
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (complete) apply.mutate();
        }}
      >
        <ol className="grid max-h-[45vh] gap-4 overflow-y-auto pr-1">
          {scale.items.map((item, index) => (
            <li key={item.id}>
              <fieldset>
                <legend className="text-sm font-medium">
                  {index + 1}. {item.label}
                </legend>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {scale.options.map((option, value) => {
                    const checked = answers[item.id] === option;
                    return (
                      <label
                        key={option}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs",
                          checked ? "border-primary bg-primary-soft font-medium text-primary" : "border-border hover:bg-secondary",
                        )}
                      >
                        <span>{option}</span>
                        <span className="tabular-nums text-muted-foreground">{value}</span>
                        <input
                          type="radio"
                          name={item.id}
                          value={option}
                          checked={checked}
                          onChange={() => setAnswers((current) => ({ ...current, [item.id]: option }))}
                          className="sr-only"
                        />
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            {Object.keys(answers).length} de {scale.items.length} respondidas
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!complete} isLoading={apply.isPending}>
              Registrar
            </Button>
          </div>
        </div>
      </form>
    </Modal>,
    document.body,
  );
}
