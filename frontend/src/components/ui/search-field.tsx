"use client";

import { Search } from "lucide-react";
import React, { useId } from "react";

import { cn } from "@/lib/utils";

/** Busca arredondada usada nas barras de filtro dos módulos. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Texto para leitores de tela; padrão é o placeholder. */
  label?: string;
  className?: string;
  id?: string;
}) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  return (
    <label htmlFor={inputId} className={cn("relative block min-w-0 flex-1 basis-[260px] sm:max-w-[420px]", className)}>
      <span className="sr-only">{label ?? placeholder}</span>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        id={inputId}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-full border border-border bg-card pl-10 pr-4 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-brand focus:ring-4 focus:ring-brand/15"
      />
    </label>
  );
}
