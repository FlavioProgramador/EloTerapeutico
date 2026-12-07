import type { Metadata } from "next";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { ResourcesPage } from "@/features/landing/modules/pages";
import "@/features/landing/styles/landing.css";
import "@/features/landing/styles/modules.css";

export const metadata: Metadata = {
  title: "Recursos | Elo Terapêutico",
  description: "Convênios, recibos, lembretes com confirmação, pagamento por link, equipe e indicadores.",
  alternates: { canonical: "/recursos" },
};

export default function Page() {
  return (
    <SmoothScroll>
      <ResourcesPage />
    </SmoothScroll>
  );
}
