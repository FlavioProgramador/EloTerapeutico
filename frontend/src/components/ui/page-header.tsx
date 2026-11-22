import React from "react";

import { cn } from "@/lib/utils";

/** Cabeçalho comum das páginas internas: título, uma frase do que a tela faz e as ações. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-4", className)}>
      <div className="min-w-0">
        <h1 className="text-[clamp(28px,3vw,38px)] font-medium leading-[1.05] tracking-[-0.035em] [text-wrap:balance]">
          {title}
        </h1>
        {description && <p className="mt-1.5 max-w-[62ch] text-[14.5px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">{actions}</div>}
    </header>
  );
}
