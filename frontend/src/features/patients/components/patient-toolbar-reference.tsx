import { Cake, Download, Search, SlidersHorizontal, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { User } from "@/contexts/auth";
import { PatientFilterPanel } from "./patient-filter-panel";
import type { PatientListFilters } from "./patient-list-config";

interface Props {
  search: string;
  filters: PatientListFilters;
  draftFilters: PatientListFilters;
  userRole?: User["role"];
  filtersOpen: boolean;
  birthdaysOnly: boolean;
  /** Só para quem pode ver prontuário; `undefined` esconde o botão. */
  pendingOnly?: boolean;
  onTogglePending?: () => void;
  filterCount: number;
  exporting: boolean;
  onSearchChange: (value: string) => void;
  onDraftFiltersChange: (filters: PatientListFilters) => void;
  onToggleFilters: () => void;
  onToggleBirthdays: () => void;
  onApplyFilters: () => void;
  onClearFilters: () => void;
  /** Ausente para quem não pode levar a base em planilha. */
  onExport?: () => void;
}

export function PatientToolbarReference(props: Props) {
  return (
    <section className="rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] p-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <label className="relative min-w-0 flex-1 xl:max-w-[520px]">
          <span className="sr-only">Buscar pacientes</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={props.search}
            onChange={(event) => props.onSearchChange(event.target.value)}
            placeholder="Buscar por nome, CPF, telefone ou e-mail"
            className="h-10 w-full rounded-full border border-border bg-card pl-10 pr-4 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-4 focus:ring-brand/15"
          />
        </label>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            size="sm"
            variant={props.birthdaysOnly ? "primary" : "outline"}
            onClick={props.onToggleBirthdays}
            leftIcon={<Cake className="h-4 w-4" />}
            aria-pressed={props.birthdaysOnly}
          >
            Aniversariantes
          </Button>
          {props.onTogglePending && (
            <Button
              size="sm"
              variant={props.pendingOnly ? "primary" : "outline"}
              onClick={props.onTogglePending}
              leftIcon={<TriangleAlert className="h-4 w-4" />}
              aria-pressed={props.pendingOnly}
            >
              Evolução pendente
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={props.onToggleFilters}
            leftIcon={<SlidersHorizontal className="h-4 w-4" />}
            aria-expanded={props.filtersOpen}
          >
            Filtros
            {props.filterCount > 0 && (
              <span className="ml-1 grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1 text-xs text-background">
                {props.filterCount}
              </span>
            )}
          </Button>
          {props.onExport ? (
            <Button
              className="col-span-2 sm:col-auto"
              size="sm"
              variant="outline"
              onClick={props.onExport}
              isLoading={props.exporting}
              leftIcon={<Download className="h-4 w-4" />}
            >
              Exportar
            </Button>
          ) : null}
        </div>
      </div>

      {props.filtersOpen && (
        <PatientFilterPanel
          filters={props.draftFilters}
          userRole={props.userRole}
          onChange={props.onDraftFiltersChange}
          onApply={props.onApplyFilters}
          onClear={props.onClearFilters}
          onClose={props.onToggleFilters}
        />
      )}
    </section>
  );
}
