/*
 * Peças das telas recriadas. Classes `lp-x-*` em modules.css.
 * Elementos com `data-in` entram em sequência quando a tela aparece.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type Tone = "ok" | "wait" | "bad" | "dark" | "new" | "muted";

export function Pill({ tone = "ok", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("lp-x-pill", `is-${tone}`)}>{children}</span>;
}

export function Window({ title, meta, actions, tabs, active, children, className }: {
  title: string;
  meta?: string;
  actions?: ReactNode;
  tabs?: string[];
  active?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("lp-x", className)}>
      <div className="lp-x-top">
        <b>{title}</b>
        {meta ? <span>{meta}</span> : null}
        <i />
        {actions}
      </div>
      {tabs ? (
        <div className="lp-x-tabs">
          {tabs.map((tab, index) => (
            <span key={tab} className={cn(index === active && "is-on")}>
              {tab}
            </span>
          ))}
        </div>
      ) : null}
      <div className="lp-x-body">{children}</div>
    </div>
  );
}

export function Avatar({ name, tone = 0 }: { name: string; tone?: number }) {
  const letters = name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("");
  return <span className={cn("lp-x-av", `t${tone % 5}`)}>{letters}</span>;
}

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("lp-x-row", className)} data-in>
      {children}
    </div>
  );
}

export function Who({ name, sub }: { name: string; sub?: string }) {
  return (
    <span className="lp-x-who">
      <b>{name}</b>
      {sub ? <small>{sub}</small> : null}
    </span>
  );
}

export function Bar({ value, tone = "accent" }: { value: number; tone?: "accent" | "ink" | "ok" }) {
  return (
    <span className="lp-x-bar" data-in>
      <i className={`is-${tone}`} style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  );
}

export function Kpi({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: Tone }) {
  return (
    <div className={cn("lp-x-kpi", tone && `is-${tone}`)} data-in>
      <small>{label}</small>
      <b>{value}</b>
      {note ? <span>{note}</span> : null}
    </div>
  );
}

export function Buttons({ items }: { items: Array<[string, boolean?]> }) {
  return (
    <span className="lp-x-btns">
      {items.map(([label, primary]) => (
        <span key={label} className={cn(primary && "is-primary")}>
          {label}
        </span>
      ))}
    </span>
  );
}

/** Cursor que "clica" num ponto da tela, para mostrar a ação. */
export function Cursor({ x, y }: { x: string; y: string }) {
  return (
    <span className="lp-x-cursor" style={{ left: x, top: y }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22">
        <path d="M4 3l7 17 2.5-7L21 10.5z" fill="#0d0d0c" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
