"use client";

import * as React from "react";
import { Eraser } from "lucide-react";

import { extendStroke, pointIn, type SignatureDrawing, startStroke, strokePath } from "@/lib/signature-drawing";
import { cn } from "@/lib/utils";

/**
 * Quadro para assinar com o dedo, o mouse ou a caneta. Quem usa só o teclado precisa de
 * outro caminho ao lado (nome em letra cursiva ou envio de imagem).
 */
export function SignaturePad({
  value,
  onChange,
  label,
  invalid,
  disabled,
}: {
  value: SignatureDrawing | null;
  onChange: (drawing: SignatureDrawing | null) => void;
  label: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const drawing = React.useRef<SignatureDrawing | null>(value);
  const pointer = React.useRef<number | null>(null);
  React.useEffect(() => {
    drawing.current = value;
  }, [value]);

  function update(next: SignatureDrawing) {
    drawing.current = next;
    onChange(next);
  }

  function start(event: React.PointerEvent<SVGSVGElement>) {
    // Um dedo por vez; no mouse, só o botão principal.
    if (disabled || pointer.current !== null || event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const current = drawing.current ?? { strokes: [], width: Math.round(box.width), height: Math.round(box.height) };
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    update(startStroke(current, pointIn({ x: event.clientX, y: event.clientY }, box, current)));
  }

  function move(event: React.PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId || !drawing.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    // O navegador junta movimentos rápidos num evento só; os do meio deixam a curva redonda.
    const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
    let next = drawing.current;
    for (const step of steps.length ? steps : [event.nativeEvent]) {
      next = extendStroke(next, pointIn({ x: step.clientX, y: step.clientY }, box, next));
    }
    if (next !== drawing.current) update(next);
  }

  function end(event: React.PointerEvent<SVGSVGElement>) {
    if (pointer.current === event.pointerId) pointer.current = null;
  }

  const empty = !value?.strokes.length;
  return (
    <div>
      {/* Branco nos dois temas, como o papel em que a assinatura vai sair. */}
      <div
        className={cn(
          "relative overflow-hidden rounded-xl border bg-white",
          invalid ? "border-danger" : "border-border",
          disabled && "opacity-60",
        )}
      >
        <svg
          role="img"
          aria-label={empty ? `${label}: em branco` : `${label}: desenhada`}
          viewBox={value ? `0 0 ${value.width} ${value.height}` : undefined}
          preserveAspectRatio="none"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className="block h-40 w-full cursor-crosshair touch-none select-none"
        >
          {value?.strokes.map((stroke, index) => (
            <path key={index} d={strokePath(stroke)} fill="none" stroke="#1d2f6f" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </svg>
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 bottom-9 h-px bg-[#cbd5e1]" />
        {empty ? (
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-[#64748b]">
            Assine aqui com o dedo ou o mouse
          </span>
        ) : null}
      </div>
      <button
        type="button"
        disabled={disabled || empty}
        onClick={() => {
          drawing.current = null;
          pointer.current = null;
          onChange(null);
        }}
        className="mt-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-md text-[13px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:text-muted-foreground disabled:no-underline"
      >
        <Eraser className="size-3.5" aria-hidden="true" /> Limpar
      </button>
    </div>
  );
}
