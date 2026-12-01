import { Eye, EyeOff, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { formatDate } from "../financeiro-formatters";

export type FinanceiroTab = "income" | "expense" | "subscriptions" | "payouts" | "invoices";

interface Props {
  hidden: boolean;
  preset: string;
  startDate: string;
  endDate: string;
  onToggleHidden: () => void;
  onPreset: (preset: string) => void;
  onStartDate: (value: string) => void;
  onEndDate: (value: string) => void;
  onNewLaunch: () => void;
}

const presets = [
  ["current", "Este mês"],
  ["previous", "Mês anterior"],
  ["next30", "Próximos 30 dias"],
  ["custom", "Personalizado"],
] as const;

function periodLabel(preset: string, startDate: string, endDate: string) {
  if (preset === "current" || preset === "previous") {
    const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${startDate}T12:00:00Z`),
    );
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return `${formatDate(startDate)} a ${formatDate(endDate)}`;
}

export function FinanceiroHeader(props: Props) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[clamp(28px,3vw,36px)] font-medium leading-none tracking-[-0.035em]">Financeiro</h1>
        <p className="mt-1.5 text-[14.5px] text-muted-foreground">
          {periodLabel(props.preset, props.startDate, props.endDate)} · recebimentos, cobranças e despesas do consultório
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Período" className="inline-flex gap-0.5 rounded-full border border-border bg-secondary/50 p-[3px]">
          {presets.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={props.preset === value}
              onClick={() => props.onPreset(value)}
              className={cn(
                "rounded-full px-3 py-1.5 text-[12.5px] transition",
                props.preset === value
                  ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {props.preset === "custom" && (
          <div className="flex items-center gap-1.5">
            <input
              aria-label="Data inicial"
              type="date"
              value={props.startDate}
              onChange={(event) => props.onStartDate(event.target.value)}
              className="h-9 rounded-full border border-border bg-card px-3 text-[13px]"
            />
            <span className="text-xs text-muted-foreground">até</span>
            <input
              aria-label="Data final"
              type="date"
              value={props.endDate}
              onChange={(event) => props.onEndDate(event.target.value)}
              className="h-9 rounded-full border border-border bg-card px-3 text-[13px]"
            />
          </div>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={props.onToggleHidden}
          leftIcon={props.hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        >
          {props.hidden ? "Mostrar valores" : "Ocultar valores"}
        </Button>
        <Button size="sm" onClick={props.onNewLaunch} leftIcon={<Plus className="h-4 w-4" />}>
          Novo lançamento
        </Button>
      </div>
    </header>
  );
}
