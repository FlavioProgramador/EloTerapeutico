"use client";

import {
  ChevronLeft,
  BookOpen,
  Plus,
  FileSpreadsheet,
  FileDown,
  User,
  Phone,
  Mail,
  Calendar,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { RecordSummary } from "../types";

interface RecordHeaderProps {
  summary: RecordSummary;
  exporting: boolean;
  onBack: () => void;
  onNewEvolution: () => void;
  onFillForm: () => void;
  onExport: () => void;
}

export function RecordHeader({
  summary,
  exporting,
  onBack,
  onNewEvolution,
  onFillForm,
  onExport,
}: RecordHeaderProps) {
  const patient = summary.patient;
  const initials = patient.full_name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-4">
      {/* Header Premium do Prontuário */}
      <div className="relative overflow-hidden rounded-2xl border border-border/40 bg-card shadow-sm">
        {/* Decorative Background Glows */}
        <div className="pointer-events-none absolute left-0 top-0 h-[300px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/10 blur-[80px]" />
        <div className="pointer-events-none absolute right-0 top-0 h-[300px] w-[500px] translate-x-1/3 -translate-y-1/3 rounded-full bg-indigo-500/5 blur-[80px]" />
        
        <div className="relative z-10 flex flex-col gap-6 p-6 lg:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            {/* Informações do Paciente */}
            <div className="flex items-start gap-5">
              <div className="relative">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/20 bg-emerald-500/10 text-2xl font-bold text-emerald-600 shadow-inner dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-400">
                  {initials}
                </div>
                <span className="absolute -bottom-1 -right-1 flex h-4 w-4">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-20"></span>
                  <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-card bg-emerald-500"></span>
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-3">
                  <h1 className="text-2xl font-bold tracking-tight text-foreground lg:text-3xl">
                    {patient.full_name}
                  </h1>
                  <span className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {patient.status_display}
                  </span>
                </div>
                
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5 font-medium">
                    <User className="h-3.5 w-3.5" />
                    {patient.age ? `${patient.age} anos` : "Idade não informada"}
                  </span>
                  <span className="flex items-center gap-1.5 font-medium">
                    <Phone className="h-3.5 w-3.5" />
                    {patient.phone || "Sem telefone"}
                  </span>
                  <span className="flex items-center gap-1.5 font-medium">
                    <Mail className="h-3.5 w-3.5" />
                    {patient.email || "Sem e-mail"}
                  </span>
                  <span className="flex items-center gap-1.5 font-medium">
                    <Calendar className="h-3.5 w-3.5" />
                    Início em {new Date(summary.treatment_start).toLocaleDateString("pt-BR")}
                  </span>
                </div>
              </div>
            </div>

            {/* Ações */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 pt-2 lg:pt-0">
              <Button
                variant="outline"
                className="h-10 border-border/50 bg-background/50 backdrop-blur-sm transition-colors hover:bg-accent/50"
                onClick={onBack}
                title="Voltar para Pacientes"
              >
                <ChevronLeft className="mr-2 h-4 w-4" />
                Voltar
              </Button>
              <Button
                variant="outline"
                className="h-10 border-border/50 bg-background/50 backdrop-blur-sm transition-colors hover:bg-accent/50"
                isLoading={exporting}
                onClick={onExport}
                leftIcon={<FileDown className="h-4 w-4" />}
              >
                Gerar PDF
              </Button>
              <Button
                variant="outline"
                className="h-10 border-border/50 bg-background/50 backdrop-blur-sm transition-colors hover:bg-accent/50"
                onClick={onFillForm}
                leftIcon={<FileSpreadsheet className="h-4 w-4" />}
              >
                Formulário
              </Button>
              <Button
                className="h-10 bg-primary font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:bg-primary/90 hover:shadow-primary/40"
                onClick={onNewEvolution}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Nova Evolução
              </Button>
            </div>
          </div>
        </div>
      </div>


    </div>
  );
}
