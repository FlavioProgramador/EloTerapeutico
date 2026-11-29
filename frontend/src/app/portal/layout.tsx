import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Portal do paciente",
  robots: { index: false, follow: false },
  // O link de entrada carrega um token na URL: não deixa vazar como referência.
  referrer: "no-referrer",
};

export default function PortalLayout({ children }: { children: ReactNode }) {
  return children;
}
