"use client";

import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { forwardRef, useId, useState } from "react";

import { cn } from "@/lib/utils";

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  label: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  error?: string;
  /** Conteúdo à direita do rótulo, como "Esqueci minha senha". */
  aside?: React.ReactNode;
  hint?: React.ReactNode;
};

const inputClass =
  "h-[46px] w-full rounded-[14px] border border-border bg-card pl-10 pr-11 text-[15px] outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/75 focus:border-brand focus:ring-4 focus:ring-brand/15 aria-[invalid=true]:border-danger";

/** Campo das telas de acesso: rótulo, ícone à esquerda e erro logo abaixo. */
export const AuthInput = forwardRef<HTMLInputElement, InputProps>(function AuthInput(
  { label, icon: Icon, error, aside, hint, id, className, children, ...props },
  ref,
) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const errorId = `${inputId}-error`;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2.5">
        <label htmlFor={inputId} className="text-[13px] font-medium text-foreground/80">
          {label}
        </label>
        {aside}
      </div>
      <div className="group relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-primary" />
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(inputClass, className)}
          {...props}
        />
        {children}
      </div>
      {hint}
      {error && (
        <p id={errorId} className="text-[12.5px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

/** Senha com botão de mostrar/ocultar e, no cadastro, medidor de força. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, "type"> & { meter?: boolean; value?: string }>(
  function PasswordInput({ meter = false, value = "", ...props }, ref) {
    const [visible, setVisible] = useState(false);
    return (
      <AuthInput
        ref={ref}
        type={visible ? "text" : "password"}
        hint={meter ? <StrengthMeter value={value} /> : undefined}
        {...props}
      >
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          aria-pressed={visible}
          className="absolute right-1.5 top-1/2 grid size-[34px] -translate-y-1/2 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          {visible ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
        </button>
      </AuthInput>
    );
  },
);

const LEVELS = [
  { label: "Muito fraca", bar: "bg-danger" },
  { label: "Fraca", bar: "bg-danger" },
  { label: "Razoável", bar: "bg-warning" },
  { label: "Boa", bar: "bg-success" },
  { label: "Forte", bar: "bg-success" },
];

/** Estimativa simples, só para orientar; quem decide é a validação do backend. */
export function passwordScore(value: string) {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^\w]/.test(value) || value.length >= 14) score += 1;
  return score;
}

function StrengthMeter({ value }: { value: string }) {
  const score = passwordScore(value);
  const level = LEVELS[score];
  return (
    <div className="grid gap-1" aria-live="polite">
      <div className="grid grid-cols-4 gap-1" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <i key={index} className="h-1 overflow-hidden rounded-full bg-secondary">
            <span
              className={cn(
                "block h-full origin-left rounded-full transition-transform duration-300",
                level.bar,
                index < score ? "scale-x-100" : "scale-x-0",
              )}
            />
          </i>
        ))}
      </div>
      <p className="flex justify-between text-xs text-muted-foreground">
        <span>Use maiúscula, minúscula, número e um símbolo</span>
        <span>{value ? level.label : ""}</span>
      </p>
    </div>
  );
}

/** Botão principal em pílula escura, com brilho ao passar o mouse. */
export function AuthSubmit({
  loading,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      type="submit"
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
      className={cn(
        "group relative mt-1 inline-flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-foreground text-[15px] font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70",
        "before:absolute before:inset-0 before:-translate-x-full before:bg-[linear-gradient(100deg,transparent_30%,rgba(255,255,255,0.18)_50%,transparent_70%)] motion-safe:hover:before:translate-x-full motion-safe:hover:before:transition-transform motion-safe:hover:before:duration-700",
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : children}
      {loading && <span className="sr-only">Aguarde</span>}
    </button>
  );
}

export function AuthAlert({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-[14px] bg-danger-soft px-3.5 py-3 text-[13.5px] text-danger motion-safe:animate-[auth-shake_0.4s]"
    >
      <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
