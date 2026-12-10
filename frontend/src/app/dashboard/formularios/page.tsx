import { Suspense } from "react";

import { FormsPage } from "@/features/forms/forms-page";

export default function FormulariosPage() {
  // A página lê ?respostas= (link do aviso do sino).
  return (
    <Suspense fallback={null}>
      <FormsPage />
    </Suspense>
  );
}
