import { Closing } from "./components/closing";
import { Facts } from "./components/facts";
import { Gallery } from "./components/gallery";
import { Growth } from "./components/growth";
import { LandingHero } from "./components/hero";
import { Manifesto } from "./components/manifesto";
import { ModulesMarquee } from "./components/marquee";
import { Modules } from "./components/modules";
import { PatientSheet } from "./components/patient-sheet";
import { Patients } from "./components/patients";
import { LandingNav } from "./components/nav";
import { SiteMetrics } from "./components/site-metrics";
import { Plans } from "./components/plans";
import { Privacy } from "./components/privacy";
import { landingSans, landingSerif } from "./fonts";

export function LandingPage() {
  return (
    <div className={`lp ${landingSans.variable} ${landingSerif.variable}`}>
      <SiteMetrics />
      <LandingNav />
      <main id="topo">
        <LandingHero />
        <ModulesMarquee />
        <Manifesto />
        <Privacy />
        <Modules />
        <Growth />
        <Gallery />
        <Facts />
        <Plans />
        <Patients />
      </main>
      <Closing />
      <PatientSheet />
    </div>
  );
}
