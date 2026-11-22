import { Closing } from "./components/closing";
import { Facts } from "./components/facts";
import { Gallery } from "./components/gallery";
import { Growth } from "./components/growth";
import { LandingHero } from "./components/hero";
import { Manifesto } from "./components/manifesto";
import { ModulesMarquee } from "./components/marquee";
import { Modules } from "./components/modules";
import { LandingNav } from "./components/nav";
import { Plans } from "./components/plans";
import { Privacy } from "./components/privacy";
import { landingSans, landingSerif } from "./fonts";

export function LandingPage() {
  return (
    <div className={`lp ${landingSans.variable} ${landingSerif.variable}`}>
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
      </main>
      <Closing />
    </div>
  );
}
