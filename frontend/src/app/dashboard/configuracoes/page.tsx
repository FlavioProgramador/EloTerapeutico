import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { SettingsPageContent } from "@/features/settings/settings-page";

export const metadata: Metadata = {
  title: "Configurações | Elo Terapêutico",
};

export default function SettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[32rem] w-full max-w-6xl rounded-2xl" />}>
      <SettingsPageContent />
    </Suspense>
  );
}
