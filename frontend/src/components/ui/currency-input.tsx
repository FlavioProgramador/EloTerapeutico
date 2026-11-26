"use client";

import * as React from "react";

import { maskMoneyTyping } from "@/lib/money";
import { cn } from "@/lib/utils";

import { Input, type InputProps } from "./input";

/**
 * Campo de dinheiro: mostra "R$", aceita só dígitos e formata enquanto a pessoa
 * digita ("15000" → "150,00"). Funciona com `register` do react-hook-form e com
 * `value` + `onChange` controlados; o valor do campo é sempre "1.234,56" e vai
 * para a API com `toApiMoney`.
 */
export const CurrencyInput = React.forwardRef<HTMLInputElement, Omit<InputProps, "type" | "leftIcon">>(
  ({ onChange, className, placeholder = "0,00", ...props }, ref) => {
    function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
      const masked = maskMoneyTyping(event.target.value);
      event.target.value = masked;
      onChange?.(event);
    }

    return (
      <Input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        leftIcon={<span className="text-sm font-medium text-muted-foreground">R$</span>}
        className={cn("text-right tabular-nums", className)}
        onChange={handleChange}
        {...props}
      />
    );
  },
);
CurrencyInput.displayName = "CurrencyInput";

/** Versão sem rótulo, para formulários com estilo próprio (input cru). */
export const BareCurrencyInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ onChange, className, placeholder = "0,00", ...props }, ref) => (
  <span className="relative block">
    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">R$</span>
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      className={cn(className, "pl-9 text-right tabular-nums")}
      onChange={(event) => {
        event.target.value = maskMoneyTyping(event.target.value);
        onChange?.(event);
      }}
      {...props}
    />
  </span>
));
BareCurrencyInput.displayName = "BareCurrencyInput";
