import type { Metadata } from "next";

import { UpgradeView } from "@/features/billing/upgrade-view";
import { asPlanFeature } from "@/features/billing/plan-access";

export const metadata: Metadata = {
  title: "Upgrade de plano | Elo Terapêutico",
};

export default async function BillingUpgradePage({
  searchParams,
}: {
  searchParams: Promise<{ recurso?: string | string[] }>;
}) {
  const { recurso } = await searchParams;
  return <UpgradeView feature={asPlanFeature(recurso)} />;
}
