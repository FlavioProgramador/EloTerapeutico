import type { Metadata } from "next";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { PricingPage } from "@/features/landing/pricing/pricing-page";
import "@/features/landing/styles/landing.css";
import "@/features/landing/styles/modules.css";
import "@/features/landing/styles/pricing.css";

export const metadata: Metadata = {
  title: "Preços | Elo Terapêutico",
  description: "Compare os planos do Elo Terapêutico recurso por recurso: agenda, prontuário, financeiro, comunicação e a Lia.",
  alternates: { canonical: "/precos" },
};

export default function Page() {
  return (
    <SmoothScroll>
      <PricingPage />
    </SmoothScroll>
  );
}
