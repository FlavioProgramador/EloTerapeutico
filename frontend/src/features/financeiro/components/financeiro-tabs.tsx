import { cn } from "@/lib/utils";

import type { FinanceiroTab } from "./financeiro-header";

const tabs: Array<{ id: FinanceiroTab; label: string }> = [
  { id: "income", label: "A receber" },
  { id: "expense", label: "A pagar" },
  { id: "subscriptions", label: "Mensalidades" },
  { id: "payouts", label: "Repasses" },
  { id: "invoices", label: "Notas fiscais" },
];

interface Props {
  value: FinanceiroTab;
  onChange: (tab: FinanceiroTab) => void;
  counts?: Partial<Record<FinanceiroTab, number | undefined>>;
}

export function FinanceiroTabs({ value, onChange, counts }: Props) {
  return (
    <nav className="flex max-w-full gap-1 border-b border-border max-sm:overflow-x-auto max-sm:overflow-y-hidden max-sm:[scrollbar-width:none]" aria-label="Seções financeiras">
      {tabs.map((item) => {
        const count = counts?.[item.id];
        return (
          <button
            key={item.id}
            type="button"
            aria-current={value === item.id ? "page" : undefined}
            onClick={() => onChange(item.id)}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13.5px] transition",
              value === item.id
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
            {count !== undefined && (
              <span className="rounded-full bg-secondary px-1.5 text-[11px] tabular-nums text-muted-foreground">{count}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
