import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { SupportPage } from "@/features/support/support-page";

export const metadata: Metadata = {
  title: "Suporte | Elo Terapêutico",
};

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[32rem] w-full max-w-5xl rounded-2xl" />}>
      <SupportPage />
    </Suspense>
  );
}
