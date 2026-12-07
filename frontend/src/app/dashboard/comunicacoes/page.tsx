import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { CommunicationsPage } from "@/features/communications/communications-page";

export default function ComunicacoesPage() {
  // Suspense: a página lê ?aba e ?status da URL (link do aviso de falha).
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[32rem] w-full max-w-6xl rounded-2xl" />}>
      <CommunicationsPage />
    </Suspense>
  );
}
