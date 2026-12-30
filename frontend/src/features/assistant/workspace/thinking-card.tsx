"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import { formatSeconds } from "./chat-rules";
import { LiaAvatar } from "./lia-ui";

/** Espera da resposta: etapas em andamento e tempo decorrido. */
export function ThinkingCard({ steps, live = false }: { steps: string[]; live?: boolean }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(
      () => setElapsed((performance.now() - started) / 1000),
      100,
    );
    return () => window.clearInterval(timer);
  }, []);

  // Com consultas reais, as etapas vêm do servidor; sem elas, aparecem aos poucos.
  const visible = live
    ? steps.length
    : Math.min(steps.length, 1 + Math.floor(elapsed / 0.6));

  return (
    <div
      className="lia-rise flex items-start gap-3"
      aria-label="A Lia está escrevendo"
    >
      <LiaAvatar className="size-9" thinking />
      <div className="flex-1">
        <div className="flex justify-between text-[13px]">
          <span className="lia-shimmer">Lia está escrevendo…</span>
          <span className="font-mono text-xs text-muted-foreground">
            {formatSeconds(elapsed)}
          </span>
        </div>
        <ul className="mt-2.5 grid gap-1.5 text-[12.5px] text-muted-foreground">
          {steps.slice(0, visible).map((step, index) => {
            const done = index < steps.length - 1;
            return (
              <li key={step} className="lia-rise flex items-center gap-2">
                <span
                  className={cn("w-3.5 text-center", done && "text-success")}
                >
                  {done ? "✓" : "·"}
                </span>
                {step}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
