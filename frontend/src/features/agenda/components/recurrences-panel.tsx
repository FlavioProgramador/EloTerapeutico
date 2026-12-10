"use client";

import { useDeferredValue, useState, useId } from "react";
import { Edit3, Pause, Play, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useRecurrenceAction, useRecurrences } from "../hooks/use-agenda";
import { agendaService } from "../services/agenda.service";
import type { AppointmentRecurrence } from "../types";
import {
  FilterSelect,
  PaginationSummary,
  SearchInput,
  StatusBadge,
  TableShell,
  Toolbar,
  fieldClass,
  formatDate,
} from "./agenda-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getAgendaErrorMessage } from "../hooks/use-agenda";
import { toast } from "sonner";
import { AGENDA_QUERY_KEYS } from "../hooks/use-agenda";

function FormField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="block space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="text-xs font-semibold text-foreground cursor-pointer select-none"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

export function RecurrencesPanel() {
  const [search, setSearch] = useState("");
  const [frequency, setFrequency] = useState("");
  const [status, setStatus] = useState("active");
  const [editing, setEditing] = useState<AppointmentRecurrence>();
  const deferredSearch = useDeferredValue(search);
  const { data: page, isLoading } = useRecurrences({
    search: deferredSearch || undefined,
    frequency: frequency || undefined,
    status: status || undefined,
    page_size: 50,
  });
  const action = useRecurrenceAction();
  const rows = page?.results || [];

  return (
    <section className="space-y-4">
      <Toolbar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar paciente ou profissional..."
        />
        <FilterSelect
          value={frequency}
          onChange={setFrequency}
          label="Frequência"
        >
          <option value="">Frequência: todas</option>
          <option value="weekly">Semanal</option>
          <option value="biweekly">Quinzenal</option>
          <option value="monthly">Mensal</option>
        </FilterSelect>
        <FilterSelect value={status} onChange={setStatus} label="Status">
          <option value="">Status: todos</option>
          <option value="active">Ativas</option>
          <option value="paused">Pausadas</option>
          <option value="ended">Encerradas</option>
        </FilterSelect>
      </Toolbar>

      <TableShell
        loading={isLoading}
        empty={!rows.length}
        emptyText="Nenhuma recorrência encontrada."
      >
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="bg-secondary/30 text-xs font-medium text-muted-foreground">
            <tr>
              {[
                "Paciente",
                "Profissional",
                "Dia/Hora",
                "Frequência",
                "Início",
                "Término",
                "Sessões",
                "Status",
                "Ações",
              ].map((label) => (
                <th key={label} className="px-4 py-3 font-semibold">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-t border-border hover:bg-secondary/15"
              >
                <td className="px-4 py-4 font-semibold">{row.patient_name}</td>
                <td className="px-4 py-4 text-muted-foreground">
                  {row.therapist_name}
                </td>
                <td className="px-4 py-4">
                  {row.next_occurrence_at
                    ? new Date(row.next_occurrence_at).toLocaleDateString(
                        "pt-BR",
                        { weekday: "short" },
                      )
                    : "—"}{" "}
                  <strong>{row.start_time.slice(0, 5)}</strong>
                </td>
                <td className="px-4 py-4">{row.frequency_display}</td>
                <td className="px-4 py-4 text-muted-foreground">
                  {formatDate(row.starts_on)}
                </td>
                <td className="px-4 py-4 text-muted-foreground">
                  {row.ends_on ? formatDate(row.ends_on) : "Sem limite"}
                </td>
                <td className="px-4 py-4">
                  {row.completed_count} realizadas / {row.occurrences_count}{" "}
                  geradas
                </td>
                <td className="px-4 py-4">
                  <StatusBadge status={row.status} />
                </td>
                <td className="px-4 py-4">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setEditing(row)}
                      aria-label="Editar recorrência"
                    >
                      <Edit3 className="size-4" />
                    </Button>
                    {row.status === "active" ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          action.mutate({ id: row.id, action: "pause" })
                        }
                        aria-label="Pausar"
                      >
                        <Pause className="size-4" />
                      </Button>
                    ) : row.status === "paused" ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          action.mutate({ id: row.id, action: "reactivate" })
                        }
                        aria-label="Reativar"
                      >
                        <Play className="size-4" />
                      </Button>
                    ) : null}
                    {row.status !== "ended" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          action.mutate({ id: row.id, action: "end" })
                        }
                        aria-label="Encerrar"
                      >
                        <Square className="size-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
      <PaginationSummary page={page?.pagination} />
      <RecurrenceEditModal
        // Remonta a cada série para o formulário abrir com os dados dela.
        key={editing?.id ?? "none"}
        item={editing}
        onClose={() => setEditing(undefined)}
      />
    </section>
  );
}

function RecurrenceEditModal({
  item,
  onClose,
}: {
  item?: AppointmentRecurrence;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const baseId = useId();
  const timeId = `${baseId}-time`;
  const durationId = `${baseId}-duration`;
  const modalityId = `${baseId}-modality`;

  const [scope, setScope] = useState<"occurrence" | "following" | "all">(
    "following",
  );
  const [time, setTime] = useState(item?.start_time.slice(0, 5) || "09:00");
  const [duration, setDuration] = useState(
    String(item?.duration_minutes || 50),
  );
  const [modality, setModality] = useState(item?.modality || "in_person");

  const mutation = useMutation({
    mutationFn: () =>
      agendaService.recurrences.applyChange(item!.id, {
        scope,
        occurrence_id: item!.next_occurrence_id!,
        changes: {
          start_time: time,
          duration_minutes: Number(duration),
          modality,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.recurrences,
      });
      await queryClient.invalidateQueries({
        queryKey: AGENDA_QUERY_KEYS.appointments,
      });
      toast.success("Recorrência atualizada.");
      onClose();
    },
    onError: (error) =>
      toast.error("Não foi possível alterar a recorrência.", {
        description: getAgendaErrorMessage(error, "Verifique conflitos de horário e tente de novo."),
      }),
  });

  if (!item) return null;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Editar recorrência"
      description={`${item.patient_name} · ${item.frequency_display}`}
      className="max-w-lg"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="block space-y-1.5">
          <span className="text-xs font-semibold text-foreground">
            Aplicar alteração em
          </span>
          <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
            {[
              ["occurrence", "Só a próxima sessão"],
              ["following", "Este e os seguintes"],
              ["all", "Todos da recorrência"],
            ].map(([value, label]) => {
              const radioId = `${baseId}-scope-${value}`;
              return (
                <div key={value} className="flex items-center gap-2">
                  <input
                    id={radioId}
                    type="radio"
                    name={`${baseId}-scope`}
                    value={value}
                    checked={scope === value}
                    onChange={() => setScope(value as typeof scope)}
                    disabled={mutation.isPending}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                  />
                  <label
                    htmlFor={radioId}
                    className="cursor-pointer select-none text-sm font-medium"
                  >
                    {label}
                  </label>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Horário" htmlFor={timeId}>
            <input
              id={timeId}
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
              disabled={mutation.isPending}
              className={fieldClass}
            />
          </FormField>
          <FormField label="Duração" htmlFor={durationId}>
            <select
              id={durationId}
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
              disabled={mutation.isPending}
              className={fieldClass}
            >
              {[30, 45, 50, 60, 90].map((value) => (
                <option key={value} value={value}>
                  {value} min
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField label="Modalidade" htmlFor={modalityId}>
          <select
            id={modalityId}
            value={modality}
            onChange={(event) =>
              setModality(
                event.target.value as AppointmentRecurrence["modality"],
              )
            }
            disabled={mutation.isPending}
            className={fieldClass}
          >
            <option value="in_person">Presencial</option>
            <option value="online">Online</option>
            <option value="hybrid">Híbrida</option>
          </select>
        </FormField>

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            isLoading={mutation.isPending}
            disabled={!item.next_occurrence_id || mutation.isPending}
          >
            Salvar
          </Button>
        </div>
      </form>
    </Modal>
  );
}
