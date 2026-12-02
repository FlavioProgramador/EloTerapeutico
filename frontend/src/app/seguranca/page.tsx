import type { Metadata } from "next";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { SecurityPage } from "@/features/landing/modules/pages";
import "@/features/landing/styles/landing.css";
import "@/features/landing/styles/modules.css";

export const metadata: Metadata = {
  title: "Segurança | Elo Terapêutico",
  description: "Prontuário cifrado, acesso por cargo, auditoria e LGPD no Elo Terapêutico.",
  alternates: { canonical: "/seguranca" },
};

export default function Page() {
  return (
    <SmoothScroll>
      <SecurityPage />
    </SmoothScroll>
  );
}
