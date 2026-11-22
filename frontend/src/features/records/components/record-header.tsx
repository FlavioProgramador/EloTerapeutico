"use client";

import { Calendar, ChevronLeft, FileDown, FileSpreadsheet, Mail, Phone, Plus, User } from "lucide-react";

import { Badge, getPatientStatusVariant } from "@/components/ui/badge";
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

/** Cabeçalho do prontuário: quem é o paciente e as ações principais, sem ruído visual. */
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
    .filter((part) => part.length > 1)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <section className="flex flex-wrap items-center justify-between gap-x-5 gap-y-4 rounded-2xl border border-border bg-card px-5 py-[18px] shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
      <div className="flex min-w-0 items-center gap-3.5">
        <div
          aria-hidden="true"
          className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary-soft text-lg font-semibold text-primary"
        >
          {initials}
        </div>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2.5 text-[26px] font-medium leading-tight tracking-[-0.03em]">
            <span className="min-w-0 break-words">{patient.full_name}</span>
            <Badge variant={getPatientStatusVariant(patient.status)}>{patient.status_display}</Badge>
          </h1>
          <div className="mt-1 flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <User aria-hidden="true" className="h-3.5 w-3.5" />
              {patient.age ? `${patient.age} anos` : "Idade não informada"}
            </span>
            {patient.phone && (
              <span className="inline-flex items-center gap-1.5">
                <Phone aria-hidden="true" className="h-3.5 w-3.5" />
                {patient.phone}
              </span>
            )}
            {patient.email && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Mail aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="truncate">{patient.email}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
              Em acompanhamento desde {new Date(summary.treatment_start).toLocaleDateString("pt-BR")}
            </span>
          </div>
        </div>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack} leftIcon={<ChevronLeft className="h-4 w-4" />} title="Voltar para Pacientes">
          Voltar
        </Button>
        <Button variant="outline" isLoading={exporting} onClick={onExport} leftIcon={<FileDown className="h-4 w-4" />}>
          Gerar PDF
        </Button>
        <Button variant="outline" onClick={onFillForm} leftIcon={<FileSpreadsheet className="h-4 w-4" />}>
          Aplicar formulário
        </Button>
        <Button onClick={onNewEvolution} leftIcon={<Plus className="h-4 w-4" />}>
          Nova evolução
        </Button>
      </div>
    </section>
  );
}
