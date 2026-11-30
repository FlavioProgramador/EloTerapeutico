"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Eye, Calendar, User, Search, AlertCircle, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PatientFormSubmissions } from "@/features/forms/components/patient-form-submissions";
import { usePatient } from "@/features/patients/hooks/use-patients";
import { recordWorkspaceService } from "../services/record-workspace.service";
import { ScalesPanel } from "./scales-panel";

export function FormsTab({ patientId }: { patientId: number }) {
  const patient = usePatient(patientId).data;
  const [searchTerm, setSearchTerm] = useState("");
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [selectedResponse, setSelectedResponse] = useState<any | null>(null);

  // Query das respostas de formulário no backend
  const { data: responses = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["records", patientId, "forms", searchTerm],
    queryFn: () => recordWorkspaceService.listForms(patientId, searchTerm),
    enabled: Number.isFinite(patientId) && patientId > 0,
  });

  const handleOpenView = (resp: any) => {
    setSelectedResponse(resp);
    setViewModalOpen(true);
  };

  if (isLoading && !searchTerm) {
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
        <h3 className="text-sm font-semibold text-foreground">Erro ao carregar formulários</h3>
        <p className="text-xs text-muted-foreground mt-1">Não foi possível buscar as respostas clínicas.</p>
        <Button size="sm" variant="outline" className="mt-4" onClick={() => refetch()}>
          Tentar novamente
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {patient && (
        <PatientFormSubmissions
          patient={{
            id: patient.id,
            name: patient.social_name || patient.full_name,
            phone: patient.phone,
            whatsapp: patient.whatsapp,
            email: patient.email,
          }}
        />
      )}
      <ScalesPanel patientId={patientId} />

      {/* Respostas antigas, importadas do prontuário: só aparecem se existirem. */}
      {(responses.length > 0 || searchTerm) && (
        <>

      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar formulários..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-background pl-10 pr-4 text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
          />
        </div>

      </div>

      {/* Histórico de Respostas */}
      <div className="space-y-4">
        {responses.length === 0 ? (
          <div className="relative flex items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 py-24">
            <EmptyState
              icon={<FileSpreadsheet className="relative z-10 h-10 w-10 text-emerald-500/40" />}
              title="Nenhum formulário preenchido"
              description={
                searchTerm
                  ? "Tente buscar com outros termos."
                  : "Nenhum questionário ou formulário clínico foi respondido para este paciente."
              }
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {responses.map((resp: any) => {
              const dateObj = new Date(resp.completed_at || resp.created_at);
              return (
                <div
                  key={resp.id}
                  className="group relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-border/40 bg-card p-5 shadow-sm transition-all hover:border-emerald-500/30 hover:shadow-md"
                >
                  
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 transition-colors group-hover:bg-emerald-500/20 dark:text-emerald-400">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleOpenView(resp)}
                      className="h-8 w-8 text-info hover:bg-info/10 hover:text-info"
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="flex flex-col gap-1">
                    <h3 className="line-clamp-2 text-sm font-bold text-foreground">
                      {resp.form_name}
                    </h3>
                    <p className="text-xs font-medium text-muted-foreground">
                      {resp.category}
                    </p>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 border-t border-border/50 pt-4">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{dateObj.toLocaleDateString("pt-BR")}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <User className="h-3.5 w-3.5" />
                      <span className="line-clamp-1">{resp.completed_by || "Paciente"}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

        </>
      )}

      {/* Modal para Visualizar Respostas do Formulário */}
      {viewModalOpen && selectedResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <Card className="w-full max-w-lg overflow-hidden shadow-xl animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between border-b border-border bg-emerald-500/5 px-6 py-4">
              <div>
                <h3 className="text-sm font-bold text-foreground">{selectedResponse.form_name}</h3>
                <p className="text-xs text-muted-foreground">Preenchido em {new Date(selectedResponse.completed_at).toLocaleDateString("pt-BR")}</p>
              </div>
              <button
                onClick={() => setViewModalOpen(false)}
                className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-6 space-y-4">
              {(() => {
                const snapshot = selectedResponse.form_snapshot || {};
                const questions = snapshot.questions || [];
                const options = snapshot.options || [];
                const respAnswers = selectedResponse.answers || {};

                return questions.map((q: any) => {
                  const val = respAnswers[q.id];
                  const matchedOpt = options.find((o: any) => o.value === val);
                  return (
                    <div key={q.id} className="flex justify-between items-center border-b border-border/40 pb-2">
                      <span className="text-xs text-foreground font-medium">{q.label}</span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <Check className="h-3 w-3" />
                        {matchedOpt ? matchedOpt.label : `Opção ${val}`}
                      </span>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="flex justify-end border-t border-border px-6 py-4 bg-muted/40">
              <Button size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white" onClick={() => setViewModalOpen(false)}>
                Fechar
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
