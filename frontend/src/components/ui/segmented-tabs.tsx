"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import React, { useId, useRef } from "react";

import { cn } from "@/lib/utils";

export interface SegmentedItem<T extends string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  count?: number | string | null;
  /** Quando a aba é uma rota, vira link. */
  href?: string;
  disabled?: boolean;
}

/**
 * Abas em pílula com marcador deslizante, as mesmas da Visão geral.
 * `variant="tabs"` usa a semântica de abas (setas trocam de aba);
 * `variant="filter"` usa botões pressionáveis para filtros.
 */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = "tabs",
  size = "md",
  className,
}: {
  items: Array<SegmentedItem<T>>;
  value: T;
  onChange?: (id: T) => void;
  ariaLabel: string;
  variant?: "tabs" | "filter";
  size?: "sm" | "md";
  className?: string;
}) {
  const layoutId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const isTabs = variant === "tabs";

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const enabled = items.filter((item) => !item.disabled);
    const index = enabled.findIndex((item) => item.id === value);
    const next =
      event.key === "Home"
        ? enabled[0]
        : event.key === "End"
          ? enabled[enabled.length - 1]
          : enabled[(index + (event.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length];
    if (!next) return;
    event.preventDefault();
    onChange?.(next.id);
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-segment="${next.id}"]`)?.focus();
    });
  };

  return (
    <div
      ref={listRef}
      role={isTabs ? "tablist" : "group"}
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        "inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full border border-border bg-secondary p-1 [scrollbar-width:none]",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        const Icon = item.icon;
        const classes = cn(
          "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          size === "sm" ? "h-7 px-3 text-[13px]" : "h-8 px-3.5 text-[13.5px]",
          active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          item.disabled && "pointer-events-none opacity-50",
        );
        const inner = (
          <>
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-full border border-border bg-card shadow-sm"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            {Icon && <Icon aria-hidden="true" className="relative h-4 w-4" />}
            <span className="relative">{item.label}</span>
            {item.count !== undefined && item.count !== null && (
              <span className="relative font-mono text-xs text-muted-foreground">{item.count}</span>
            )}
          </>
        );
        // Link de rota indica a página atual; botão de filtro, se está pressionado.
        const a11y = item.href
          ? { "aria-current": active ? ("page" as const) : undefined }
          : isTabs
            ? { role: "tab" as const, "aria-selected": active, tabIndex: active ? 0 : -1 }
            : { "aria-pressed": active };
        return item.href ? (
          <Link
            key={item.id}
            href={item.href}
            data-segment={item.id}
            className={classes}
            onClick={() => onChange?.(item.id)}
            {...a11y}
          >
            {inner}
          </Link>
        ) : (
          <button
            key={item.id}
            type="button"
            data-segment={item.id}
            disabled={item.disabled}
            className={classes}
            onClick={() => onChange?.(item.id)}
            {...a11y}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}
