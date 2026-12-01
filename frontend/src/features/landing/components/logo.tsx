import Link from "next/link";

import { LogoMark } from "@/components/brand/logo-mark";

export { LogoMark };

export function Logo({ href = "#topo" }: { href?: string }) {
  return (
    <Link className="lp-logo" href={href} aria-label="Elo Terapêutico, início">
      <LogoMark />
      elo
    </Link>
  );
}
