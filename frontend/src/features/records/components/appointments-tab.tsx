"use client";

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Clock,
  FileEdit,
  Eye,
  AlertCircle,
  Stethoscope,
  CalendarDays,
  UserMinus,
  Ban,
  Trash2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { dateTimeInputs } from "@/features/agenda/lib/agenda-rules";
import { agendaService } from "@/features/agenda/services/agenda.service";
import type { AgendaAppointment } from "@/features/agenda/types";
import { useConfirm } from "@/components/ui/confirm-dialog";

// Note: Using AgendaAppointment since it has the detailed properties needed
// and matches the response from agendaService.
type Appointment = AgendaAppointment;

interface AppointmentsTabProps {
  patientId: number;
  onNewEvolution: (appointmentId: number) => void;
  onViewEvolution: (evolutionId: number) => void;
}

export function AppointmentsTab({
  patientId,
  onNewEvolution,
  onViewEvolution,
}: AppointmentsTabProps) {
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"all" | "active" | "archived">("active");
  const queryClient = useQueryClient();
  
  const [rescheduleAppointment, setRescheduleAppointment] = useState<Appointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");

  const {
    data: appointments = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["records", patientId, "appointments", page],
    queryFn: () => agendaService.list({ patient: patientId, page }),
    enabled: Number.isFinite(patientId) && patientId > 0,
  });

  const filteredAppointments = appointments.filter((appt: any) => {
    if (filter === "all") return true;
    if (filter === "active") return appt.status !== "cancelled" && appt.status !== "missed";
    if (filter === "archived") return appt.status === "cancelled" || appt.status === "missed";
    return true;
  });

  const invalidateList = async () => {
    await queryClient.invalidateQueries({ queryKey: ["records", Number(patientId), "appointments"] });
    refetch();
  };

  const cancelMutation = useMutation({
    mutationFn: (id: number) => agendaService.appointments.transition(id, 'cancel'),
    onSuccess: () => {
      toast.success("Consulta cancelada.");
      invalidateList();
    }
  });

  const noShowMutation = useMutation({
    mutationFn: (id: number) => agendaService.appointments.transition(id, 'mark-no-show'),
    onSuccess: () => {
      toast.success("Falta registrada.");
      invalidateList();
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => agendaService.appointments.remove(id),
    onSuccess: () => {
      toast.success("Consulta excluída.");
      invalidateList();
    }
  });

  const rescheduleMutation = useMutation({
    mutationFn: ({ id, start_time, end_time }: { id: number; start_time: string; end_time: string }) => 
      agendaService.appointments.reschedule(id, { start_time, end_time }),
    onSuccess: () => {
      toast.success("Consulta remarcada com sucesso!");
      invalidateList();
      setRescheduleAppointment(null);
    }
  });

  const handleReschedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleAppointment || !rescheduleDate || !rescheduleTime) return;
    
    try {
      const startDate = new Date(`${rescheduleDate}T${rescheduleTime}`);
      const start_time = startDate.toISOString();
      const endDate = new Date(startDate.getTime() + ((rescheduleAppointment.duration_minutes || 60) * 60000));
      const end_time = endDate.toISOString();

      rescheduleMutation.mutate({ id: rescheduleAppointment.id, start_time, end_time });
    } catch (err) {
      toast.error("Data ou hora inválida.");
    }
  };

  const getStatusBadge = (status: string) => {
    const base = "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium";
    switch (status) {
      case "scheduled":
        return <span className={cn(base, "bg-info/10 text-info dark:text-info")}>Agendada</span>;
      case "confirmed":
        return <span className={cn(base, "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>Confirmada</span>;
      case "completed":
        return <span className={cn(base, "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}>Realizada</span>;
      case "cancelled":
        return <span className={cn(base, "bg-rose-500/10 text-rose-600 dark:text-rose-400")}>Cancelada</span>;
      case "missed":
        return <span className={cn(base, "bg-muted text-muted-foreground")}>Faltou</span>;
      case "rescheduled":
        return <span className={cn(base, "bg-primary/10 text-primary dark:text-primary")}>Remarcada</span>;
      default:
        return <span className={cn(base, "bg-secondary text-secondary-foreground")}>{status}</span>;
    }
  };

  const getEvolutionBadge = (appointment: any) => {
    if (appointment.evolution_id) {
      const isDraft = appointment.evolution_status === "draft";
      return (
        <span
          className={cn(
            "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
            isDraft
              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          )}
        >
          {isDraft ? "Rascunho" : "Finalizada"}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
        Sem evolução
      </span>
    );
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted/50" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center">
        <AlertCircle className="h-8 w-8 text-destructive mb-2" />
        <h3 className="text-sm font-semibold text-foreground">
          Erro ao carregar consultas
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          Ocorreu um erro ao buscar o histórico de consultas.
        </p>
        <Button
          size="sm"
          variant="outline"
          className="mt-4"
          onClick={() => refetch()}
        >
          Tentar novamente
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <SegmentedTabs
        ariaLabel="Filtrar consultas"
        variant="filter"
        size="sm"
        value={filter}
        onChange={setFilter}
        items={[
          { id: "all", label: "Todas" },
          { id: "active", label: "Ativas" },
          { id: "archived", label: "Arquivadas" },
        ]}
      />

      {filteredAppointments.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card">
          <EmptyState
            icon={<Calendar />}
            title="Nenhuma consulta encontrada"
            description="Não há consultas para o filtro selecionado."
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredAppointments.map((appointment: any) => {
            const dateObj = new Date(appointment.start_time);
            const isCompleted = appointment.status === "completed";
            const isCancelledOrMissed = appointment.status === "cancelled" || appointment.status === "missed";
            const hasEvolution = !!appointment.evolution_id;
            const month = dateObj.toLocaleString("pt-BR", { month: "short" }).replace(".", "").toUpperCase();
            const day = dateObj.getDate();

            return (
              <div
                key={appointment.id}
                className={cn(
                  "group relative flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 transition-colors lg:flex-row lg:items-center",
                  isCancelledOrMissed ? "opacity-75" : "hover:bg-secondary/40"
                )}
              >
                {/* Data Block */}
                <div className="flex shrink-0 items-center gap-3">
                  <div
                    className={cn(
                      "w-14 rounded-xl border border-border bg-card py-1 text-center",
                      isCancelledOrMissed && "text-muted-foreground",
                    )}
                  >
                    <b className="block text-xl font-medium leading-tight">{day.toString().padStart(2, "0")}</b>
                    <span className="text-xs uppercase tracking-[0.06em] text-muted-foreground">{month}</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                    <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                    {dateObj.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>

                {/* Detalhes */}
                <div className="flex flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {getStatusBadge(appointment.status)}
                    {getEvolutionBadge(appointment)}
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <Stethoscope aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                      {appointment.therapist_name || "Profissional"}
                    </div>
                  </div>
                </div>

                {/* Ações */}
                <div className="flex items-center gap-2 pt-2 lg:pt-0 lg:pl-4">
                  {hasEvolution ? (
                    <Button
                      variant="outline"
                      onClick={() => onViewEvolution(appointment.evolution_id!)}
                      className="w-full lg:w-auto"
                      leftIcon={<Eye className="h-4 w-4" />}
                    >
                      Ver evolução
                    </Button>
                  ) : isCompleted ? (
                    <Button
                      onClick={() => onNewEvolution(appointment.id)}
                      className="w-full lg:w-auto"
                      leftIcon={<FileEdit className="h-4 w-4" />}
                    >
                      Registrar evolução
                    </Button>
                  ) : isCancelledOrMissed ? (
                    <span className="inline-flex h-9 w-full items-center justify-center rounded-full px-3 text-sm text-muted-foreground lg:w-auto">
                      Arquivada
                    </span>
                  ) : (
                    <span className="inline-flex h-9 w-full items-center justify-center rounded-full px-3 text-sm text-muted-foreground lg:w-auto">
                      Aguardando
                    </span>
                  )}

                  {/* Ações Rápidas Inline */}
                  <div className="flex items-center gap-1 border-l border-border/50 pl-2 ml-2">
                    {!isCompleted && !isCancelledOrMissed && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Remarcar"
                          onClick={() => {
                            const { date, time } = dateTimeInputs(appointment.start_time);
                            setRescheduleDate(date);
                            setRescheduleTime(time);
                            setRescheduleAppointment(appointment);
                          }}
                        >
                          <CalendarDays className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-amber-500 hover:bg-amber-500/10 hover:text-amber-600 dark:hover:text-amber-400"
                          title="Marcar falta"
                          onClick={async () => {
                            if (
                              await confirm({
                                title: "Marcar falta?",
                                description: "A consulta fica registrada como falta do paciente.",
                                confirmLabel: "Marcar falta",
                              })
                            ) {
                              noShowMutation.mutate(appointment.id);
                            }
                          }}
                        >
                          <UserMinus className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-amber-600 hover:bg-amber-500/10 dark:text-amber-500 dark:hover:text-amber-400"
                          title="Cancelar"
                          onClick={async () => {
                            if (
                              await confirm({
                                title: "Cancelar esta consulta?",
                                confirmLabel: "Cancelar consulta",
                                cancelLabel: "Voltar",
                                tone: "danger",
                              })
                            ) {
                              cancelMutation.mutate(appointment.id);
                            }
                          }}
                        >
                          <Ban className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:bg-destructive/10"
                      title="Excluir permanentemente"
                      onClick={async () => {
                        if (
                          await confirm({
                            title: "Excluir esta consulta?",
                            description: "A consulta e os dados ligados a ela serão apagados. Não dá para desfazer.",
                            confirmLabel: "Excluir",
                            tone: "danger",
                          })
                        ) {
                          deleteMutation.mutate(appointment.id);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Remarcação */}
      <Modal
        isOpen={!!rescheduleAppointment}
        onClose={() => setRescheduleAppointment(null)}
        title="Remarcar Consulta"
        description="Escolha a nova data e horário para a consulta."
        className="max-w-md"
      >
        <form onSubmit={handleReschedule} className="mt-4 flex flex-col gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Nova Data</label>
            <Input
              type="date"
              required
              value={rescheduleDate}
              onChange={(e) => setRescheduleDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Novo Horário (Início)</label>
            <Input
              type="time"
              required
              value={rescheduleTime}
              onChange={(e) => setRescheduleTime(e.target.value)}
            />
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRescheduleAppointment(null)}
              disabled={rescheduleMutation.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" isLoading={rescheduleMutation.isPending}>
              Salvar alterações
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

