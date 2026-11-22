/**
 * EmptyState – a mesma tela vazia em todos os módulos: ícone em bloco, título,
 * uma explicação útil e as ações.
 */

import React from "react";

import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      role="status"
      aria-label={title}
      className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}
    >
      {icon && (
        <div className="mb-4 grid h-[52px] w-[52px] place-items-center rounded-2xl border border-border bg-secondary text-muted-foreground [&_svg]:h-[22px] [&_svg]:w-[22px]">
          {icon}
        </div>
      )}
      <h3 className="mb-1 text-[15px] font-medium text-foreground">{title}</h3>
      {description && (
        <p className="max-w-[44ch] text-[13.5px] leading-relaxed text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
