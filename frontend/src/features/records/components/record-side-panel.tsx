"use client";

import { motion, useReducedMotion } from "framer-motion";
import { FileText, Target } from "lucide-react";

import { cn } from "@/lib/utils";
import type { RecordSummary } from "../types";

const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const card =
  "rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]";

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/** Metas e documentos recentes ao lado das consultas: o contexto do tratamento num relance. */
export function RecordSidePanel({
  summary,
  onOpenDocuments,
}: {
  summary: RecordSummary;
  onOpenDocuments: () => void;
}) {
  const reduce = useReducedMotion();
  const goals = summary.goals.filter((goal) => goal.status !== "archived").slice(0, 3);
  const inProgress = summary.goals.filter((goal) => goal.status === "active").length;
  const documents = summary.recent_documents.slice(0, 3);

  return (
    <aside className="grid content-start gap-3" aria-label="Resumo do tratamento">
      <section className={card} aria-labelledby="record-goals-title">
        <div className="flex items-start justify-between gap-3 px-5 pt-[18px]">
          <div>
            <h2 id="record-goals-title" className="text-[15px] font-medium">Metas terapêuticas</h2>
            <p className="text-[13px] text-muted-foreground">
              {inProgress ? `${inProgress} em andamento` : "Nenhuma em andamento"}
            </p>
          </div>
        </div>
        <div className="px-3 pb-3.5 pt-2">
          {goals.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-3 text-[13px] text-muted-foreground">
              <Target aria-hidden="true" className="h-4 w-4" />
              Nenhuma meta definida para este paciente.
            </p>
          ) : (
            goals.map((goal, index) => {
              const done = goal.status === "completed";
              return (
                <div key={goal.id} className="grid gap-1.5 rounded-xl px-2 py-2.5 transition hover:bg-secondary">
                  <div className="flex justify-between gap-2.5 text-[13.5px]">
                    <b className="font-medium">{goal.title}</b>
                    <span className="font-mono text-xs text-muted-foreground">{goal.progress}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                    <motion.i
                      className={cn("block h-full origin-left rounded-full", done ? "bg-info" : "bg-brand")}
                      style={{ width: `${Math.min(100, Math.max(0, goal.progress))}%` }}
                      initial={reduce ? false : { scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.8, delay: 0.15 + index * 0.08, ease: [0.2, 0.8, 0.2, 1] }}
                    />
                  </div>
                  <small className="text-xs text-muted-foreground">{goal.status_display}</small>
                </div>
              );
            })
          )}
        </div>
      </section>

      <section className={card} aria-labelledby="record-docs-title">
        <div className="flex items-start justify-between gap-3 px-5 pt-[18px]">
          <div>
            <h2 id="record-docs-title" className="text-[15px] font-medium">Documentos recentes</h2>
            <p className="text-[13px] text-muted-foreground">Anexos e documentos do prontuário</p>
          </div>
          <button type="button" onClick={onOpenDocuments} className="shrink-0 whitespace-nowrap text-[13px] font-medium text-primary hover:underline">
            Ver arquivos
          </button>
        </div>
        <div className="px-3 pb-3.5 pt-2">
          {documents.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-3 text-[13px] text-muted-foreground">
              <FileText aria-hidden="true" className="h-4 w-4" />
              Nenhum documento anexado ainda.
            </p>
          ) : (
            documents.map((document) => (
              <div key={document.id} className="grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl px-2 py-2 transition hover:bg-secondary">
                <span className="grid h-[34px] w-[34px] place-items-center rounded-[10px] border border-border bg-secondary text-muted-foreground">
                  <FileText aria-hidden="true" className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <b className="block truncate text-[13.5px] font-medium">{document.original_name}</b>
                  <small className="text-xs text-muted-foreground">
                    {document.category_display} · {formatSize(document.size_bytes)}
                  </small>
                </span>
                <time className="font-mono text-xs text-muted-foreground" dateTime={document.created_at}>
                  {dayMonth.format(new Date(document.created_at))}
                </time>
              </div>
            ))
          )}
        </div>
      </section>
    </aside>
  );
}
