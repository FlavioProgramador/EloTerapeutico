import type { Metadata } from "next";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { ModulesHubPage } from "@/features/landing/modules/pages";
import "@/features/landing/styles/landing.css";
import "@/features/landing/styles/modules.css";

export const metadata: Metadata = {
  title: "Módulos | Elo Terapêutico",
  description: "Os oito módulos do Elo Terapêutico e o que cada cargo da equipe vê.",
  alternates: { canonical: "/modulos" },
};

export default function Page() {
  return (
    <SmoothScroll>
      <ModulesHubPage />
    </SmoothScroll>
  );
}
