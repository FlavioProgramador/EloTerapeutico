"use client";

import { Search } from "lucide-react";

import type { DocumentsWorkspaceController } from "../../hooks/use-documents-workspace";
import { BulkSendBar, ExpiredLinksNotice } from "../bulk-send";
import { GeneratedFilters } from "../generated-filters";
import { fieldClass, focusRingClass } from "./workspace-states";

const TYPE_OPTIONS = [
  ["declaration", "Declaração"],
  ["report", "Relatório"],
  ["referral", "Encaminhamento"],
  ["certificate", "Atestado"],
  ["consent", "Consentimento"],
] as const;

const STATUS_OPTIONS = [
  ["active", "Ativo"],
  ["inactive", "Inativo"],
  ["draft", "Rascunho"],
  ["processing", "Processando"],
  ["completed", "Concluído"],
  ["failed", "Falhou"],
  ["archived", "Arquivado"],
] as const;

/** Busca e filtros comuns, mais os filtros, o aviso e o envio em lote dos emitidos. */
export function WorkspaceToolbar({ ws }: { ws: DocumentsWorkspaceController }) {
  const showsSpecialty = ws.tab === "templates" || ws.tab === "evolution" || ws.libraryOpen;
  const onIssued = ws.tab === "generated" && !ws.libraryOpen;

  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={ws.search}
            onChange={(event) => ws.updateSearch(event.target.value)}
            placeholder="Buscar por nome, paciente ou número"
            className={`${fieldClass} w-full pl-10 ${focusRingClass}`}
            aria-label="Buscar documentos"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            className={`${fieldClass} ${focusRingClass}`}
            value={ws.typeFilter}
            onChange={(event) => ws.changeTypeFilter(event.target.value)}
            aria-label="Filtrar por tipo"
          >
            <option value="">Todos os tipos</option>
            {TYPE_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            className={`${fieldClass} ${focusRingClass}`}
            value={ws.statusFilter}
            onChange={(event) => ws.changeStatusFilter(event.target.value)}
            aria-label="Filtrar por status"
          >
            <option value="">Todos os status</option>
            {STATUS_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {showsSpecialty && (
            <input
              className={`${fieldClass} w-40 ${focusRingClass}`}
              value={ws.specialtyFilter}
              onChange={(event) => ws.changeSpecialtyFilter(event.target.value)}
              placeholder="Especialidade"
              aria-label="Filtrar por especialidade"
            />
          )}
        </div>
      </div>

      {onIssued && (
        <div className="-mt-3">
          <GeneratedFilters
            patients={ws.patientsQuery.data?.results ?? []}
            values={ws.issuedFilters}
            fieldClass={`${fieldClass} ${focusRingClass}`}
            onChange={ws.changeIssuedFilters}
          />
        </div>
      )}
      {onIssued && ws.canSend && (
        <ExpiredLinksNotice onShow={() => ws.changeIssuedFilters({ ...ws.issuedFilters, delivery: "expired" })} />
      )}
      {onIssued && ws.canSend && <BulkSendBar selected={ws.selected} onClear={ws.clearSelection} />}
    </>
  );
}
