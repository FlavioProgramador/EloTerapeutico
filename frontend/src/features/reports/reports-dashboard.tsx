"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, CalendarDays, ChevronDown, DollarSign, Download, FileText, Gauge, Loader2, RefreshCw, TrendingUp, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState as EmptyStatePanel } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";

import { AppointmentsReportView } from "./components/appointments-report";
import { FinancialReportView } from "./components/financial-report";
import { IndicatorsReport } from "./components/indicators-report";
import { OnlineSchedulingReportView } from "./components/online-scheduling-report";
import { PatientsReportView } from "./components/patients-report";
import { reportsService, type ReportParams } from "./report-service";
import type {
  AppointmentsReport,
  FinancialReport,
  OnlineSchedulingReport,
  PatientsReport,
  ReportTab,
} from "./types";

const tabs: Array<{
  key: ReportTab;
  label: string;
  icon: typeof CalendarDays;
}> = [
  { key: "indicators", label: "Indicadores", icon: Gauge },
  { key: "appointments", label: "Atendimentos", icon: CalendarDays },
  { key: "patients", label: "Pacientes", icon: Users },
  { key: "financial", label: "Financeiro", icon: DollarSign },
  { key: "online-scheduling", label: "Agendamento online", icon: TrendingUp },
];

const periodOptions = [
  { value: "today", label: "Hoje" },
  { value: "this_week", label: "Esta semana" },
  { value: "this_month", label: "Este mês" },
  { value: "last_30_days", label: "Últimos 30 dias" },
  { value: "last_90_days", label: "Últimos 90 dias" },
  { value: "this_year", label: "Este ano" },
  { value: "custom", label: "Personalizado" },
];

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const surface =
  "rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]";

/** Esqueleto no formato das abas: quatro indicadores e dois gráficos. */
function ReportSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className={`${surface} h-[104px] animate-pulse`} />
        ))}
      </div>
      <div className="grid gap-3 xl:grid-cols-12">
        <div className={`${surface} h-[360px] animate-pulse xl:col-span-8`} />
        <div className={`${surface} h-[360px] animate-pulse xl:col-span-4`} />
      </div>
    </div>
  );
}

export function ReportsDashboard() {
  const [activeTab, setActiveTab] = useState<ReportTab>("indicators");
  const isIndicators = activeTab === "indicators";
  const [period, setPeriod] = useState("this_month");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [riskDays, setRiskDays] = useState(30);
  const reduce = useReducedMotion();

  const params = useMemo<ReportParams>(
    () => ({
      period,
      start_date: period === "custom" ? startDate : undefined,
      end_date: period === "custom" ? endDate : undefined,
      risk_days: riskDays,
      page_size: 25,
    }),
    [period, startDate, endDate, riskDays],
  );
  const report = useQuery({
    queryKey: ["reports", activeTab, params],
    queryFn: () => reportsService.byTab(activeTab, params),
    // A aba Indicadores busca os próprios dados (por mês), sem o filtro de período.
    enabled: !isIndicators && (period !== "custom" || Boolean(startDate && endDate)),
    // Ao trocar o filtro de risco, mantém os gráficos na tela em vez de piscar o esqueleto.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === activeTab ? previous : undefined,
  });

  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);

  async function handleExport(format: "csv" | "pdf") {
    setExporting(format);
    try {
      const blob = await reportsService.download(activeTab, format, params);
      downloadBlob(blob, `relatorio-${activeTab}.${format}`);
      toast.success(format === "pdf" ? "PDF gerado." : "Relatório exportado.");
    } catch {
      toast.error(
        format === "pdf"
          ? "Não foi possível gerar o PDF. Tente de novo ou exporte em CSV."
          : "Não foi possível exportar o relatório. Tente de novo.",
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Relatórios"
        description="Como o consultório está indo: atendimentos, pacientes, dinheiro e agendamento online."
        actions={
          isIndicators ? undefined : (
          <>
            <label className="relative inline-flex">
              <span className="sr-only">Período</span>
              <select
                className="h-10 appearance-none rounded-full border border-border bg-card pl-4 pr-9 text-sm font-medium outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
              >
                {periodOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </label>
            {period === "custom" && (
              <>
                <input
                  type="date"
                  aria-label="Data inicial"
                  className="h-10 rounded-full border border-border bg-card px-4 text-sm"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                />
                <input
                  type="date"
                  aria-label="Data final"
                  className="h-10 rounded-full border border-border bg-card px-4 text-sm"
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                />
              </>
            )}
            <Button
              variant="outline"
              leftIcon={exporting === "csv" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              disabled={exporting !== null}
              onClick={() => void handleExport("csv")}
            >
              Exportar CSV
            </Button>
            <Button
              variant="outline"
              leftIcon={exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
              disabled={exporting !== null}
              onClick={() => void handleExport("pdf")}
            >
              Exportar PDF
            </Button>
          </>
          )
        }
      />
      <SegmentedTabs
        ariaLabel="Relatórios"
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map((tab) => ({ id: tab.key, label: tab.label, icon: tab.icon }))}
      />
      {isIndicators && <IndicatorsReport />}
      {!isIndicators && report.isLoading && <ReportSkeleton />}
      {!isIndicators && report.isError && (
        <Card>
          <EmptyStatePanel
            icon={<AlertTriangle />}
            title="Não foi possível carregar o relatório"
            description="Verifique sua conexão e tente novamente."
            action={
              <Button variant="outline" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => report.refetch()}>
                Tentar novamente
              </Button>
            }
          />
        </Card>
      )}
      {!isIndicators && !report.isLoading && !report.isError && report.data && (
        <motion.div
          key={activeTab}
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
          className={report.isFetching ? "opacity-70 transition-opacity" : "transition-opacity"}
        >
          {activeTab === "appointments" && <AppointmentsReportView data={report.data as AppointmentsReport} />}
          {activeTab === "patients" && (
            <PatientsReportView data={report.data as PatientsReport} riskDays={riskDays} onRiskDays={setRiskDays} />
          )}
          {activeTab === "financial" && <FinancialReportView data={report.data as FinancialReport} />}
          {activeTab === "online-scheduling" && (
            <OnlineSchedulingReportView data={report.data as OnlineSchedulingReport} />
          )}
        </motion.div>
      )}
    </div>
  );
}
