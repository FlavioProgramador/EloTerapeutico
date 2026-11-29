"use client";

import { useParams } from "next/navigation";

import { TreatmentPlanSummary } from "@/features/records/components/treatment-plan-summary";

export default function TreatmentPlanSummaryPage() {
  const params = useParams<{ patientId: string }>();
  return <TreatmentPlanSummary patientId={Number(params.patientId)} />;
}
