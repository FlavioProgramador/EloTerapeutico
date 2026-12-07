import type { Metadata } from "next";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { PatientsPage } from "@/features/landing/modules/pages";
import "@/features/landing/styles/landing.css";
import "@/features/landing/styles/modules.css";

export const metadata: Metadata = {
  title: "Para pacientes | Elo Terapêutico",
  description: "Como o paciente marca, confirma, responde e paga pelo celular, sem criar conta.",
  alternates: { canonical: "/para-pacientes" },
};

export default function Page() {
  return (
    <SmoothScroll>
      <PatientsPage />
    </SmoothScroll>
  );
}
