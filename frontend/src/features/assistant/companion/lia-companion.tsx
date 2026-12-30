"use client";

import Link from "next/link";

import { LiaMascot } from "@/components/brand/lia-mascot";

/** A Lia no canto das telas do painel. */
export function LiaCompanion() {
  return (
    <Link
      href="/dashboard/lia"
      aria-label="Falar com a Lia"
      title="Falar com a Lia"
      className="absolute bottom-4 right-4 z-30 rounded-[28px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden md:right-6"
    >
      <LiaMascot className="block h-[68px] w-16 drop-shadow-[0_8px_12px_rgba(0,0,0,0.18)]" />
    </Link>
  );
}
