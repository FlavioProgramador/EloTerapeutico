"use client";

import { useId } from "react";
import { Caveat } from "next/font/google";

import { SignaturePad } from "@/components/ui/signature-pad";
import type { SignatureDrawing } from "@/lib/signature-drawing";
import { cn } from "@/lib/utils";

import type { SignatureMethod } from "./signature-form";

// A mesma letra que o servidor usa no PDF.
const cursive = Caveat({ subsets: ["latin", "latin-ext"], weight: "400" });

const METHODS: Array<{ value: SignatureMethod; label: string }> = [
  { value: "drawn", label: "Desenhar" },
  { value: "typed", label: "Usar meu nome" },
];

/** Como a assinatura vai aparecer no PDF: desenhada ou com o nome em letra cursiva. */
export function SignatureChoice({
  method,
  onMethod,
  drawing,
  onDrawing,
  name,
  invalid,
  disabled,
}: {
  method: SignatureMethod;
  onMethod: (method: SignatureMethod) => void;
  drawing: SignatureDrawing | null;
  onDrawing: (drawing: SignatureDrawing | null) => void;
  name: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const typed = name.trim();
  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium">Sua assinatura</legend>
      <div className="mb-3 mt-1.5 grid grid-cols-2 gap-2">
        {METHODS.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 text-center text-[13px] transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-primary/15",
              method === option.value ? "border-primary bg-primary/5 font-medium" : "border-border hover:bg-secondary",
            )}
          >
            <input
              type="radio"
              name={`${id}-method`}
              value={option.value}
              checked={method === option.value}
              onChange={() => onMethod(option.value)}
              className="size-4 shrink-0 accent-primary"
            />
            {option.label}
          </label>
        ))}
      </div>
      {method === "drawn" ? (
        <SignaturePad value={drawing} onChange={onDrawing} label="Quadro da assinatura" invalid={invalid} disabled={disabled} />
      ) : (
        <div className="rounded-xl border border-border bg-white px-4 pb-4 pt-6 text-center">
          <p className={cn(cursive.className, "break-words border-b border-[#cbd5e1] text-[34px] leading-tight text-[#1d2f6f]")}>
            {typed || <span className="font-sans text-sm text-[#64748b]">Digite seu nome completo acima</span>}
          </p>
        </div>
      )}
    </fieldset>
  );
}
