"use client";

import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  FileDown,
  RefreshCw,
  Download,
  Calendar,
  User,
  FileText,
  AlertCircle,
  Play,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SkeletonTable } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { recordWorkspaceService } from "../services/record-workspace.service";
import { toast } from "sonner";

interface ExportsTabProps {
  patientId: number;
}

export function ExportsTab({ patientId }: ExportsTabProps) {
  const queryClient = useQueryClient();
  const [selectedType, setSelectedType] = useState("Completo");
  const [selectedPeriod, setSelectedPeriod] = useState("Todo o período");

  // Query das exportações clínicas no backend
  const {
    data: exports = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["records", patientId, "exports"],
    queryFn: () => recordWorkspaceService.listExports(patientId),
    enabled: Number.isFinite(patientId) && patientId > 0,
  });

  // Polling controlado das exportações: roda a cada 3 segundos apenas se houver algum job PENDING ou PROCESSING
  useEffect(() => {
    const hasActiveJobs = exports.some(
      (job) => job.status === "PENDING" || job.status === "PROCESSING",
    );

    if (!hasActiveJobs) return;

    const interval = setInterval(() => {
      refetch();
    }, 3000);

    return () => clearInterval(interval);
  }, [exports, refetch]);

  // Mutação para solicitar nova exportação
  const createMutation = useMutation({
    mutationFn: () =>
      recordWorkspaceService.createExport(
        patientId,
        selectedType,
        selectedPeriod,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["records", patientId, "exports"],
      });
      toast.success(
        "Solicitação de exportação criada com sucesso! O arquivo está sendo gerado em segundo plano.",
      );
    },
    onError: (err: any) => {
      toast.error(
        `Falha ao criar exportação: ${err.response?.data?.detail || err.message}`,
      );
    },
  });

  // Mutação para reprocessar exportação falha
  const retryMutation = useMutation({
    mutationFn: (exportId: number) =>
      recordWorkspaceService.retryExport(exportId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["records", patientId, "exports"],
      });
      toast.success(
        "O reprocessamento do arquivo foi iniciado em segundo plano.",
      );
    },
    onError: (err: any) => {
      toast.error(
        `Falha ao reiniciar processamento: ${err.response?.data?.detail || err.message}`,
      );
    },
  });

  const handleDownload = async (job: any) => {
    try {
      toast.info("Iniciando download do prontuário...");
      await recordWorkspaceService.downloadExport(job.id, job.filename);
      toast.success("Download concluído!");
    } catch (err: any) {
      toast.error(`Erro ao fazer download: ${err.message}`);
    }
  };

  const getStatusBadge = (status: string) => {
    const base = "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-medium";
    switch (status) {
      case "PENDING":
        return (
          <span className={cn(base, "bg-slate-500/10 text-slate-600 dark:text-slate-400")}>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-500" />
            Fila
          </span>
        );
      case "PROCESSING":
        return (
          <span className={cn(base, "bg-sky-500/10 text-sky-600 dark:text-sky-400")}>
            <RefreshCw className="h-2.5 w-2.5 animate-spin" />
            Processando
          </span>
        );
      case "COMPLETED":
        return (
          <span className={cn(base, "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}>
            Concluído
          </span>
        );
      case "FAILED":
        return (
          <span className={cn(base, "bg-rose-500/10 text-rose-600 dark:text-rose-400")}>
            Falhou
          </span>
        );
      case "EXPIRED":
        return (
          <span className={cn(base, "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>
            Expirado
          </span>
        );
      default:
        return (
          <span className={cn(base, "bg-secondary text-secondary-foreground")}>
            {status}
          </span>
        );
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return "--";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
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
          Erro ao carregar exportações
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          Não foi possível recuperar o histórico de relatórios gerados.
        </p>
        <Button
          size="md"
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
    <div className="space-y-6">
      {/* Painel de Solicitação */}
      <Card className="p-5 border border-border/40 bg-card shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-end justify-between">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 flex-1 max-w-xl">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Tipo de Exportação
              </label>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm ring-offset-background"
              >
                <option value="Completo">
                  Prontuário Completo (Evoluções + Fichas)
                </option>
                <option value="Apenas Evoluções">
                  Apenas Evoluções Clínicas
                </option>
                <option value="Apenas Documentos">
                  Apenas Arquivos & Anexos
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Período
              </label>
              <select
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm ring-offset-background"
              >
                <option value="Todo o período">Todo o período clínico</option>
                <option value="Últimos 30 dias">Últimos 30 dias</option>
                <option value="Últimos 90 dias">Últimos 90 dias</option>
                <option value="Ano corrente">Ano corrente</option>
              </select>
            </div>
          </div>

          <Button
            size="md"
            onClick={() => createMutation.mutate()}
            isLoading={createMutation.isPending}
            leftIcon={<Play className="h-4 w-4" />}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            Iniciar Exportação
          </Button>
        </div>
      </Card>

      {/* Histórico de Exportações */}
      <div className="space-y-4">
        {exports.length === 0 ? (
          <div className="relative flex items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 py-24">
            <div className="absolute h-40 w-40 rounded-full bg-indigo-500/5 blur-[60px]" />
            <EmptyState
              icon={<FileDown className="relative z-10 h-10 w-10 text-indigo-500/40" />}
              title="Nenhuma exportação solicitada"
              description="Você pode gerar relatórios em PDF do prontuário e baixá-los a qualquer momento."
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {exports.map((job: any) => {
              const dateObj = new Date(job.created_at);
              const isCompleted = job.status === "COMPLETED";
              const isFailedOrExpired = job.status === "FAILED" || job.status === "EXPIRED";

              return (
                <div
                  key={job.id}
                  className="group relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-border/40 bg-card p-5 shadow-sm transition-all hover:border-indigo-500/30 hover:shadow-md"
                >
                  <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500/40 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
                  
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 transition-colors group-hover:bg-indigo-500/20 dark:text-indigo-400">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="flex items-center gap-1">
                      {isCompleted ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDownload(job)}
                          className="h-8 w-8 text-sky-600 hover:bg-sky-500/10 hover:text-sky-700"
                          title="Fazer download"
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      ) : isFailedOrExpired ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => retryMutation.mutate(job.id)}
                          isLoading={retryMutation.isPending}
                          className="h-8 w-8 text-amber-600 hover:bg-amber-500/10"
                          title="Tentar reprocessar exportação"
                        >
                          <RefreshCw className="h-4 w-4" />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <h3 className="line-clamp-2 text-sm font-bold text-foreground" title={job.filename}>
                      {job.filename}
                    </h3>
                    <p className="text-xs font-medium text-muted-foreground">
                      {job.export_type} • {formatBytes(job.size_bytes)}
                    </p>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 border-t border-border/50 pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Calendar className="h-3.5 w-3.5" />
                        <span>{dateObj.toLocaleDateString("pt-BR")}</span>
                      </div>
                      {getStatusBadge(job.status)}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <User className="h-3.5 w-3.5" />
                      <span className="line-clamp-1">{job.created_by_name || "Sistema"}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
