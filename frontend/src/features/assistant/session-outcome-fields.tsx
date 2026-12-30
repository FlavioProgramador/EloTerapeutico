"use client";

import { cn } from "@/lib/utils";

import { toggleOutcome, type SessionOutcome, type SessionRow } from "./session-outcomes";

const OPTIONS: Array<[SessionOutcome, string, string]> = [
  ["completed", "Realizada", "border-success/60 bg-success-soft text-success"],
  ["missed", "Falta", "border-danger/60 bg-danger-soft text-danger"],
];

/** Uma linha por sessão: quem decide como foi é a pessoa, não a Lia. */
export function SessionOutcomeFields({
  rows,
  disabled,
  readOnly,
  onChange,
}: {
  rows: SessionRow[];
  disabled: boolean;
  readOnly: boolean;
  onChange: (rows: SessionRow[]) => void;
}) {
  return (
    <ul className="mt-3 grid gap-2">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-secondary/60 px-3 py-2">
          <span id={`lia-sessao-${row.id}`} className="min-w-[10rem] flex-1 text-[13px]">
            {row.label}
          </span>
          {readOnly || row.registered ? (
            <span className="text-[13px] font-medium">
              {OPTIONS.find(([value]) => value === row.outcome)?.[1] ?? "Sem registro"}
            </span>
          ) : (
            <span role="group" aria-labelledby={`lia-sessao-${row.id}`} className="flex gap-1.5">
              {OPTIONS.map(([value, label, tone]) => (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={row.outcome === value}
                  onClick={() => onChange(toggleOutcome(rows, row.id, value))}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    row.outcome === value ? tone : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
