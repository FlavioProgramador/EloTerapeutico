"use client";

import { useRef, useState } from "react";

import { gsap, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

const STAGES = [
  { title: "Acolher", text: "O primeiro contato vira cadastro e a primeira sessão marcada na agenda." },
  { title: "Registrar", text: "Anamnese e evoluções vão para o prontuário, que só quem atende consegue abrir." },
  { title: "Acompanhar", text: "Metas, formulários e lembretes mantêm o tratamento vivo entre uma sessão e outra." },
  { title: "Florescer", text: "Os relatórios mostram a evolução do paciente e a saúde do consultório.", serif: true },
];

const BRANCHES = [
  "M200 300 C 170 285, 140 270, 112 238",
  "M201 255 C 232 240, 262 226, 292 196",
  "M200 210 C 176 196, 158 176, 146 146",
  "M202 180 C 222 166, 240 148, 250 118",
];

const SPOTS: Array<[number, number]> = [
  [112, 238], [146, 146], [250, 118], [292, 196], [202, 150], [176, 128], [228, 98], [130, 200],
  [276, 160], [160, 96], [214, 128], [244, 170], [120, 170], [186, 104], [300, 170], [262, 132], [138, 124],
];
const GREENS = ["#7f9a7c", "#93ad8a"];
const AUTUMN = ["#d6a03c", "#e2712b", "#c4553a"];

/* Folhas geradas de forma determinística: 2 verdes (etapa 3) e 1 de outono (etapa 4) por ponto. */
const LEAVES = SPOTS.flatMap(([x, y], i) =>
  [0, 1, 2].map((k) => ({
    key: `${i}-${k}`,
    cx: x + ((k * 17 + i * 3) % 26) - 13,
    cy: y + ((k * 11 + i * 5) % 22) - 11,
    r: 9 + ((i * 7 + k * 5) % 13),
    autumn: k === 2,
    fill: k === 2 ? AUTUMN[(i + k) % 3] : GREENS[(i + k) % 2],
  })),
);

/** A árvore cresce em quatro etapas conforme a rolagem: tronco, galhos, folhas, outono. */
export function Growth() {
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(
        { motion: "(prefers-reduced-motion: no-preference)", desktop: "(min-width: 900px)" },
        (context) => {
          if (!context.conditions?.motion) return;
          const desktop = Boolean(context.conditions?.desktop);
          const lines = gsap.utils.toArray<SVGPathElement>(".lp-tree-trunk, .lp-tree-branch");
          gsap.set(lines, { strokeDasharray: 1, strokeDashoffset: 1 });
          gsap.set(".lp-leaf", { scale: 0, transformOrigin: "50% 50%", transformBox: "fill-box" });
          gsap
            .timeline({
              defaults: { ease: "none" },
              scrollTrigger: {
                trigger: root.current,
                start: desktop ? "top top" : "top 70%",
                end: desktop ? "bottom bottom" : "bottom 60%",
                scrub: 0.6,
                onUpdate: (self) => {
                  const index = Math.min(STAGES.length - 1, Math.floor(self.progress * STAGES.length));
                  setActive((current) => (current === index ? current : index));
                },
              },
            })
            .to(".lp-tree-trunk", { strokeDashoffset: 0, duration: 1 })
            .to(".lp-tree-branch", { strokeDashoffset: 0, duration: 1, stagger: 0.15 })
            .to(".lp-leaf-green", { scale: 1, duration: 1, stagger: { each: 0.03, from: "random" }, ease: "back.out(2)" })
            .to(".lp-leaf-autumn", { scale: 1, duration: 1, stagger: { each: 0.03, from: "random" }, ease: "back.out(2)" });
        },
      );
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-grow" id="processo" aria-labelledby="lp-grow-title">
      <div className="lp-grow-sticky lp-wrap">
        <p className="lp-grow-head lp-label" id="lp-grow-title">
          Do primeiro contato à alta
        </p>
        <div className="lp-tree" aria-hidden="true">
          <svg viewBox="0 0 400 460">
            <ellipse cx="200" cy="440" rx="120" ry="10" fill="#e2e2dc" />
            <path
              className="lp-tree-trunk"
              pathLength={1}
              d="M200 440 C 198 380, 204 330, 200 270 S 196 190, 202 150"
              stroke="#2a2420"
              strokeWidth="7"
              fill="none"
              strokeLinecap="round"
            />
            {BRANCHES.map((d, index) => (
              <path
                key={d}
                className="lp-tree-branch"
                pathLength={1}
                d={d}
                stroke="#2a2420"
                strokeWidth={index < 2 ? 4 : 3.5}
                fill="none"
                strokeLinecap="round"
              />
            ))}
            {LEAVES.map((leaf) => (
              <circle
                key={leaf.key}
                className={cn("lp-leaf", leaf.autumn ? "lp-leaf-autumn" : "lp-leaf-green")}
                cx={leaf.cx}
                cy={leaf.cy}
                r={leaf.r}
                fill={leaf.fill}
                opacity={0.93}
              />
            ))}
          </svg>
        </div>
        <ol className="lp-stages">
          {STAGES.map((stage, index) => (
            <li key={stage.title} className={cn("lp-stage-i", index === active && "is-on")}>
              <span className="lp-mod-n">{String(index + 1).padStart(2, "0")}</span>
              <h3>{stage.serif ? <span className="lp-serif">{stage.title}</span> : stage.title}</h3>
              <p>{stage.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
