"use client";

import {
  Calendar,
  History,
  FolderOpen,
  FileSpreadsheet,
  FileDown,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { RecordTab } from "../types";

interface RecordTabsNavProps {
  activeTab: RecordTab;
  onChange: (tab: RecordTab) => void;
}

const tabs = [
  {
    id: "appointments",
    label: "Consultas",
    shortLabel: "Consultas",
    icon: Calendar,
  },
  {
    id: "evolutions",
    label: "Evoluções",
    shortLabel: "Evoluções",
    icon: History,
  },
  {
    id: "documents",
    label: "Arquivos",
    shortLabel: "Arquivos",
    icon: FolderOpen,
  },
  {
    id: "forms",
    label: "Formulários",
    shortLabel: "Formulários",
    icon: FileSpreadsheet,
  },
  {
    id: "exports",
    label: "Exportações",
    shortLabel: "Exportações",
    icon: FileDown,
  },
] satisfies Array<{
  id: RecordTab;
  label: string;
  shortLabel: string;
  icon: typeof History;
}>;

export function RecordTabsNav({ activeTab, onChange }: RecordTabsNavProps) {
  return (
    <div className="relative mb-8 mt-2 flex w-full">
      <nav
        className="flex w-full overflow-x-auto rounded-full border border-border/50 bg-muted/40 p-1.5 shadow-inner backdrop-blur-sm sm:w-auto"
        aria-label="Seções do prontuário"
      >
        {tabs.map(({ id, label, shortLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={cn(
                "relative flex min-w-max flex-1 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all duration-300 sm:flex-none",
                active
                  ? "bg-background text-foreground shadow-sm ring-1 ring-border/50"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
              aria-current={active ? "page" : undefined}
            >
              <Icon className={cn("h-4 w-4", active ? "text-primary" : "")} />
              <span className="hidden sm:inline">{label}</span>
              <span className="sm:hidden">{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
