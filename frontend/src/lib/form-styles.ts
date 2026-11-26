import { cn } from "./utils";

/**
 * Estilo único dos campos de formulário: 44px, cantos de 12px, foco laranja
 * suave e borda vermelha no erro (via aria-invalid). Serve para <input>,
 * <select> e <textarea> crus; o componente Input já usa o mesmo visual.
 * Select tem altura fixa (o navegador não respeita bem padding vertical nele).
 */
export const fieldControlClass =
  "min-h-11 w-full rounded-xl border border-border bg-card px-3.5 py-2 text-sm text-foreground outline-none transition " +
  "[&:is(select)]:h-11 [&:is(select)]:cursor-pointer [&:is(select)]:py-0 " +
  "placeholder:text-muted-foreground/70 hover:border-border-strong " +
  "focus:border-primary focus:ring-4 focus:ring-primary/15 " +
  "aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/15 " +
  "disabled:cursor-not-allowed disabled:bg-secondary/60 disabled:opacity-60";

export const fieldSelectClass = fieldControlClass;

export const fieldTextareaClass = cn(fieldControlClass, "min-h-24 resize-y py-2.5 leading-6");
