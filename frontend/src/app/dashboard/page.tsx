"use client";

import { useSearchParams } from "next/navigation";

import { PlanFeatureGate } from "@/features/billing/plan-restriction";
import { DashboardHome } from "@/features/dashboard/dashboard-home";
import { ReportsDashboard } from "@/features/reports/reports-dashboard";

export default function DashboardPage() {
  const searchParams = useSearchParams();
  if (searchParams.get("view") !== "reports") return <DashboardHome />;
  return (
    <PlanFeatureGate feature="reports">
      <ReportsDashboard />
    </PlanFeatureGate>
  );
}
