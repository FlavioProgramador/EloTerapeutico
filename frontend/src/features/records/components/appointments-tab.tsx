"use client";

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Clock,
  Video,
  User,
  FileEdit,
  Eye,
  AlertCircle,
  Stethoscope,
  MoreVertical,
  CalendarDays,
  UserMinus,
  Ban,
  Trash2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { agendaService } from "@/features/agenda/services/agenda.service";
import type { AgendaAppointment } from "@/features/agenda/types";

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
    const base = "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium";
    switch (status) {
      case "scheduled":
        return <span className={cn(base, "bg-sky-500/10 text-sky-600 dark:text-sky-400")}>Agendada</span>;
      case "confirmed":
        return <span className={cn(base, "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>Confirmada</span>;
      case "completed":
        return <span className={cn(base, "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}>Realizada</span>;
      case "cancelled":
        return <span className={cn(base, "bg-rose-500/10 text-rose-600 dark:text-rose-400")}>Cancelada</span>;
      case "missed":
        return <span className={cn(base, "bg-muted text-muted-foreground")}>Faltou</span>;
      case "rescheduled":
        return <span className={cn(base, "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400")}>Remarcada</span>;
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
            "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium",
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
      <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
        Pendente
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
      <div className="flex items-center gap-2 overflow-x-auto pb-2 sm:pb-0 scrollbar-hide">
        <Button
          variant={filter === "all" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("all")}
          className={cn("rounded-full", filter === "all" ? "" : "border-border/50 text-muted-foreground")}
        >
          Todas
        </Button>
        <Button
          variant={filter === "active" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("active")}
          className={cn("rounded-full", filter === "active" ? "" : "border-border/50 text-muted-foreground")}
        >
          Ativas
        </Button>
        <Button
          variant={filter === "archived" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("archived")}
          className={cn("rounded-full", filter === "archived" ? "" : "border-border/50 text-muted-foreground")}
        >
          Arquivadas
        </Button>
      </div>

      {filteredAppointments.length === 0 ? (
        <div className="relative flex items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 py-24">
          <div className="absolute h-40 w-40 rounded-full bg-primary/5 blur-[60px]" />
          <EmptyState
            icon={<Calendar className="h-10 w-10 text-primary/40" />}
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
                  "group relative flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-sm transition-all sm:flex-row sm:items-center sm:p-5",
                  isCancelledOrMissed ? "border-border/30 opacity-70" : "border-border/60 hover:border-primary/20 hover:shadow-md"
                )}
              >
                {/* Decoration */}
                <div className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-gradient-to-b from-primary/40 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />

                {/* Data Block */}
                <div className="flex shrink-0 items-center gap-4 sm:w-32 sm:flex-col sm:items-start sm:gap-1">
                  <div className={cn("flex items-baseline gap-1", isCancelledOrMissed ? "text-muted-foreground" : "text-primary")}>
                    <span className="text-3xl font-black leading-none tracking-tighter">{day.toString().padStart(2, "0")}</span>
                    <span className="text-xs font-bold uppercase tracking-wider">{month}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    {dateObj.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>

                {/* Detalhes */}
                <div className="flex flex-1 flex-col gap-3 sm:border-l sm:border-border/50 sm:pl-6">
                  <div className="flex flex-wrap items-center gap-2">
                    {getStatusBadge(appointment.status)}
                    {getEvolutionBadge(appointment)}
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <Stethoscope className="h-4 w-4 text-primary/60" />
                      {appointment.therapist_name || "Profissional"}
                    </div>
                  </div>
                </div>

                {/* Ações */}
                <div className="flex items-center gap-2 pt-2 sm:pt-0 sm:pl-4">
                  {hasEvolution ? (
                    <Button
                      variant="secondary"
                      onClick={() => onViewEvolution(appointment.evolution_id!)}
                      className="w-full sm:w-auto bg-primary/10 text-primary hover:bg-primary/20"
                      leftIcon={<Eye className="h-4 w-4" />}
                    >
                      Ver Evolução
                    </Button>
                  ) : isCompleted ? (
                    <Button
                      variant="outline"
                      onClick={() => onNewEvolution(appointment.id)}
                      className="w-full sm:w-auto border-primary/20 text-primary hover:bg-primary/5"
                      leftIcon={<FileEdit className="h-4 w-4" />}
                    >
                      Evoluir
                    </Button>
                  ) : isCancelledOrMissed ? (
                    <Button
                      variant="ghost"
                      disabled
                      className="w-full sm:w-auto opacity-50"
                    >
                      Arquivada
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      disabled
                      className="w-full sm:w-auto opacity-50"
                    >
                      Aguardando
                    </Button>
                  )}

                  {/* Ações Rápidas Inline */}
                  <div className="flex items-center gap-1 border-l border-border/50 pl-2 ml-2">
                    {!isCompleted && !isCancelledOrMissed && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-primary hover:bg-primary/10"
                          title="Remarcar"
                          onClick={() => {
                            const d = new Date(appointment.start_time);
                            setRescheduleDate(d.toISOString().split('T')[0]);
                            setRescheduleTime(d.toTimeString().substring(0, 5));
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
                          onClick={() => {
                            if(confirm("Deseja marcar que o paciente faltou?")) {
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
                          onClick={() => {
                            if(confirm("Deseja cancelar esta consulta?")) {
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
                      onClick={() => {
                        if(confirm("Deseja excluir permanentemente esta consulta e seus dados associados?")) {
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

