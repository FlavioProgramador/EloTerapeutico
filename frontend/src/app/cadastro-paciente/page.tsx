import type { Metadata } from "next";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { landingSans, landingSerif } from "@/features/landing/fonts";
import { PatientRegistrationFlow } from "@/features/patient-registration/components/patient-registration-flow";
import "@/features/landing/styles/landing.css";
import "@/features/patient-registration/styles/registration.css";

export const metadata: Metadata = {
  title: "Cadastro do paciente | Elo Terapêutico",
  description: "Link seguro para o paciente completar o próprio cadastro.",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default function PatientRegistrationPage() {
  return (
    <SmoothScroll>
      <div className={`lp ${landingSans.variable} ${landingSerif.variable}`}>
        <PatientRegistrationFlow />
      </div>
    </SmoothScroll>
  );
}
