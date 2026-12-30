import { useId } from "react";

import { LiaMascot, type LiaMood } from "@/components/brand/lia-mascot";
import { cn } from "@/lib/utils";

/** Janela com a Lia no parapeito: fim de tarde no tema claro, anoitecer no escuro. */
export function LiaScene({ className, mood }: { className?: string; mood?: LiaMood }) {
  const id = useId().replace(/:/g, "");
  const sky = `lia-sky-${id}`;
  const pane = `lia-pane-${id}`;

  return (
    <div aria-hidden="true" className={cn("relative", className)}>
      <svg viewBox="0 0 300 270" className="block w-full">
        <defs>
          <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="hsl(var(--lia-sky-top))" />
            <stop offset="1" stopColor="hsl(var(--lia-sky-low))" />
          </linearGradient>
          <clipPath id={pane}>
            <path d="M50 232V128a92 92 0 0 1 184 0v104z" />
          </clipPath>
        </defs>
        <path d="M40 232V128a102 102 0 0 1 204 0v104z" fill="hsl(var(--lia-frame))" />
        <g clipPath={`url(#${pane})`}>
          <path d="M50 30h190v210H50z" fill={`url(#${sky})`} />
          <circle cx="188" cy="104" r="21" fill="#fff1d6" />
          <path d="M40 190q50-44 104-18t100-16v90H40z" fill="hsl(var(--lia-hill))" />
          <path d="M40 216q60-30 110-8t94-10v50H40z" fill="hsl(var(--lia-hill-near))" />
        </g>
        <path d="M142 36v196" stroke="hsl(var(--lia-frame))" strokeWidth="6" />
        <rect x="14" y="230" width="272" height="15" rx="5" fill="hsl(var(--lia-wood))" />
        <path d="M26 245h248v25H26z" fill="hsl(var(--lia-wood-dark))" />
        <g transform="translate(222 156)">
          <path
            d="M20 40Q14 12 2 6q-2 20 18 34M20 40Q22 4 38-6q8 26-18 46M20 40q14-16 28-12-6 16-28 12"
            fill="#7fa474"
          />
          <path d="M4 40h34l-5 34H9z" fill="#d9774a" />
          <path d="M2 38h38v9H2z" fill="#e88d5e" />
        </g>
        <g transform="translate(26 208)">
          <path d="M0 0h22v14q0 8-8 8H8q-8 0-8-8z" fill="#fff7ea" />
          <path d="M22 4q9 0 8 6t-9 5" fill="none" stroke="#fff7ea" strokeWidth="3" />
        </g>
      </svg>
      <LiaMascot mood={mood} className="absolute bottom-[12.2%] left-[22%] w-[39%]" />
    </div>
  );
}
