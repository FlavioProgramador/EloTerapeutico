import { Suspense } from "react";

import { FinanceiroDashboard } from "@/features/financeiro/financeiro-dashboard";

export default function FinanceiroPage() {
  return (
    <Suspense>
      <FinanceiroDashboard />
    </Suspense>
  );
}
