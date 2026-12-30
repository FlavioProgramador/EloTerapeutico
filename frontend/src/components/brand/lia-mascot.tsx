import { useId } from "react";

import { cn } from "@/lib/utils";

/** `idle` por perto · `thinking` consultando · `happy` algo confirmado · `resting` sem pendências. */
export type LiaMood = "idle" | "thinking" | "happy" | "resting";

const INK = "#4a2408";

function Eye({ x, mood }: { x: number; mood: LiaMood }) {
  if (mood === "resting" || mood === "happy") {
    const curve = mood === "resting" ? "41q5 4 10 0" : "42q5 -7 10 0";
    return <path d={`M${x - 5} ${curve}`} fill="none" stroke={INK} strokeWidth="2.7" strokeLinecap="round" />;
  }
  const looking = mood === "thinking";
  const cx = looking ? x + 1.5 : x;
  return (
    <g className="lia-eye">
      <ellipse cx={cx} cy={looking ? 37 : 40} rx="3.6" ry="4.6" fill={INK} />
      <circle cx={cx + 1.4} cy={looking ? 35 : 38} r="1.3" fill="#fff" />
    </g>
  );
}

/**
 * A Lia: os dois elos da marca viram os óculos dela. `animated={false}` a deixa
 * parada (avatares pequenos); as animações param com prefers-reduced-motion.
 */
export function LiaMascot({
  className,
  mood = "idle",
  animated = true,
}: {
  className?: string;
  mood?: LiaMood;
  animated?: boolean;
}) {
  const body = `lia-body-${useId().replace(/:/g, "")}`;

  return (
    <svg
      viewBox="0 0 76 80"
      aria-hidden="true"
      data-mood={mood}
      className={cn("inline-block shrink-0", animated && "lia-mascot", className)}
    >
      <defs>
        <radialGradient id={body} cx="34%" cy="26%" r="82%">
          <stop offset="0" stopColor="#ffe9c9" />
          <stop offset=".35" stopColor="#fdbf78" />
          <stop offset=".8" stopColor="#e58a3c" />
          <stop offset="1" stopColor="#c96f28" />
        </radialGradient>
      </defs>
      <ellipse cx="38" cy="75" rx="20" ry="3" fill="#000" opacity=".16" />
      <g className="lia-bob">
        <path d="M38 17q-1-6 2-9" fill="none" stroke="#5f8557" strokeWidth="2.6" strokeLinecap="round" />
        <path className="lia-leaf" d="M40 9q3-9 14-7-2 10-14 7z" fill="#86ad7b" />
        <path d="M38 15c18 0 29 12 29 29S56 73 38 73 9 61 9 44 20 15 38 15z" fill={`url(#${body})`} />
        <g fill="none" stroke="#fff3df" strokeWidth="3.2" strokeLinecap="round">
          <path d="M32 33.5a10 10 0 1 0 0 13" />
          <path d="M44 46.5a10 10 0 1 0 0-13" />
        </g>
        <Eye x={25} mood={mood} />
        <Eye x={51} mood={mood} />
        <path
          d={mood === "thinking" ? "M35 55h6" : "M33 53q5 5 10 0"}
          fill="none"
          stroke={INK}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <g fill="#e8653a" opacity=".45">
          <ellipse cx="17.5" cy="53" rx="3.8" ry="2.3" />
          <ellipse cx="58.5" cy="53" rx="3.8" ry="2.3" />
        </g>
      </g>
    </svg>
  );
}
