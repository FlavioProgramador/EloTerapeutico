import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * Marca da Lia: orbe âmbar com o "elo" (dois anéis entrelaçados) do logotipo.
 * `thinking` acelera a respiração enquanto ela escreve; `animated={false}` deixa
 * a marca parada (botões pequenos). Animações respeitam prefers-reduced-motion.
 */
export function LiaLogo({
  className,
  thinking = false,
  animated = true,
}: {
  className?: string;
  thinking?: boolean;
  animated?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const orb = `lia-orb-${id}`;
  const ring = `lia-ring-${id}`;
  const shine = `lia-shine-${id}`;

  return (
    <span
      aria-hidden="true"
      data-thinking={thinking}
      data-animated={animated}
      className={cn("lia-mark inline-block shrink-0 rounded-full", className)}
    >
      <svg viewBox="0 0 64 64" className="block size-full">
        <defs>
          <radialGradient id={orb} cx="32%" cy="28%" r="80%">
            <stop offset="0" stopColor="#fff4e2" />
            <stop offset=".18" stopColor="#ffd29a" />
            <stop offset=".5" stopColor="#e2933f" />
            <stop offset=".82" stopColor="#9b5a22" />
            <stop offset="1" stopColor="#5c3412" />
          </radialGradient>
          <linearGradient id={ring} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff6e8" />
            <stop offset="1" stopColor="#ffe0b8" stopOpacity=".78" />
          </linearGradient>
          <radialGradient id={shine} cx="70%" cy="78%" r="45%">
            <stop offset="0" stopColor="#78c8a0" stopOpacity=".5" />
            <stop offset="1" stopColor="#78c8a0" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="32" cy="32" r="30" fill={`url(#${orb})`} />
        <circle cx="32" cy="32" r="30" fill={`url(#${shine})`} />
        <circle cx="32" cy="32" r="29.5" fill="none" stroke="#fff" strokeOpacity=".14" />
        <ellipse cx="22" cy="18" rx="10" ry="6" fill="#fff" opacity=".26" />
        <g fill="none" stroke={`url(#${ring})`} strokeWidth="3.6" strokeLinecap="round">
          <path d="M27.5 24.5a8 8 0 1 0 0 15" />
          <path d="M36.5 39.5a8 8 0 1 0 0-15" />
        </g>
        <circle cx="32" cy="32" r="2.4" fill="#fff8ee" />
      </svg>
    </span>
  );
}
