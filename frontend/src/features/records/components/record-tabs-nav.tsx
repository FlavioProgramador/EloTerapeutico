"use client";

import { Calendar, FileDown, FileSpreadsheet, FolderOpen, History, ListChecks, Target } from "lucide-react";

import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import type { RecordTab } from "../types";

interface RecordTabsNavProps {
  activeTab: RecordTab;
  onChange: (tab: RecordTab) => void;
}

const tabs: Array<{ id: RecordTab; label: string; icon: typeof History }> = [
  { id: "appointments", label: "Consultas", icon: Calendar },
  { id: "evolutions", label: "Evoluções", icon: History },
  { id: "plan", label: "Plano terapêutico", icon: Target },
  { id: "documents", label: "Arquivos", icon: FolderOpen },
  { id: "forms", label: "Formulários", icon: FileSpreadsheet },
  { id: "tasks", label: "Tarefas", icon: ListChecks },
  { id: "exports", label: "Exportações", icon: FileDown },
];

export function RecordTabsNav({ activeTab, onChange }: RecordTabsNavProps) {
  return (
    <div className="mb-6 mt-1">
      <SegmentedTabs ariaLabel="Seções do prontuário" value={activeTab} onChange={onChange} items={tabs} />
    </div>
  );
}
