import * as React from "react";

import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  /** Texto de ajuda abaixo do campo (some quando há erro). */
  hint?: React.ReactNode;
  /** Mostra "opcional" à direita do rótulo. */
  optional?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  variant?: "default" | "underline";
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      type = "text",
      label,
      error,
      hint,
      optional,
      leftIcon,
      rightIcon,
      id,
      variant = "default",
      ...props
    },
    ref,
  ) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;
    const ariaDescribedBy = [props["aria-describedby"], error ? errorId : hint ? hintId : null]
      .filter(Boolean)
      .join(" ");

    return (
      <div className="flex w-full flex-col gap-1.5 group">
        {label && (
          <label
            htmlFor={inputId}
            className={cn(
              "transition-colors",
              variant === "underline"
                ? "text-xs font-semibold uppercase tracking-wider text-muted-foreground group-focus-within:text-primary"
                : "flex items-baseline gap-0.5 text-sm font-medium text-foreground"
            )}
          >
            {label}
            {props.required && variant === "default" ? (
              <span aria-hidden="true" className="text-primary">*</span>
            ) : null}
            {optional && variant === "default" ? (
              <span className="ml-auto text-xs font-normal text-muted-foreground">opcional</span>
            ) : null}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <div className={cn(
              "pointer-events-none absolute flex items-center justify-center transition-colors",
              variant === "default" ? "left-3.5 text-muted-foreground" : "left-0 text-muted-foreground group-focus-within:text-primary"
            )}>
              {leftIcon}
            </div>
          )}
          <input
            ref={ref}
            type={type}
            id={inputId}
            aria-describedby={ariaDescribedBy || undefined}
            aria-invalid={error ? "true" : props["aria-invalid"]}
            className={cn(
              "h-11 w-full text-base text-text-primary transition-all duration-150",
              "placeholder:text-text-muted/60 focus:outline-none",
              "[&:-webkit-autofill]:[transition:background-color_9999s_ease-in-out_0s] [&:-webkit-autofill]:[-webkit-text-fill-color:#1a1a1a]",
              variant === "default" && [
                "rounded-xl border border-border bg-card px-3.5 sm:text-sm hover:border-border-strong",
                "focus:border-primary focus:ring-4 focus:ring-primary/15",
                "disabled:bg-background-subtle",
                error && "border-danger hover:border-danger focus:border-danger focus:ring-danger/15",
              ],
              variant === "underline" && [
                "rounded-none border-0 border-b-2 border-border bg-transparent px-0 py-2 !outline-none focus:!outline-none",
                "focus:border-primary focus:border-b-primary focus:ring-0",
                error && "border-danger focus:border-danger focus:border-b-danger",
              ],
              "disabled:cursor-not-allowed disabled:text-text-muted disabled:opacity-60",
              leftIcon && (variant === "default" ? "pl-10.5" : "pl-8"),
              rightIcon && (variant === "default" ? "pr-10.5" : "pr-8"),
              className,
            )}
            {...props}
          />
          {rightIcon && (
            <div className={cn(
              "absolute flex items-center justify-center transition-colors",
              variant === "default" ? "right-3.5 text-text-muted" : "right-0 text-muted-foreground group-focus-within:text-primary"
            )}>
              {rightIcon}
            </div>
          )}
        </div>
        {error ? (
          <span id={errorId} className="text-xs font-medium text-danger" role="alert">
            {error}
          </span>
        ) : hint ? (
          <span id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </div>
    );
  },
);

Input.displayName = "Input";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: React.ReactNode;
  optional?: boolean;
  /** Mostra "12/500" quando há maxLength. */
  showCount?: boolean;
  /** Tamanho atual do texto, para campos não controlados (ex.: register + useWatch). */
  currentLength?: number;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, hint, optional, showCount, currentLength, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;
    const ariaDescribedBy = [props["aria-describedby"], error ? errorId : hint ? hintId : null]
      .filter(Boolean)
      .join(" ");
    const [count, setCount] = React.useState(() => String(props.value ?? props.defaultValue ?? "").length);
    const valueLength = currentLength ?? (props.value !== undefined ? String(props.value).length : count);

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="flex items-baseline gap-0.5 text-sm font-medium text-foreground"
          >
            {label}
            {props.required ? <span aria-hidden="true" className="text-primary">*</span> : null}
            {optional ? <span className="ml-auto text-xs font-normal text-muted-foreground">opcional</span> : null}
          </label>
        )}
        <textarea
          ref={ref}
          id={inputId}
          aria-describedby={ariaDescribedBy || undefined}
          aria-invalid={error ? "true" : props["aria-invalid"]}
          className={cn(
            "min-h-[100px] w-full resize-y rounded-xl border border-border bg-card px-3.5 py-2.5 text-base leading-6 text-text-primary transition-all duration-150 sm:text-sm hover:border-border-strong",
            "placeholder:text-text-muted/60",
            "focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15",
            "disabled:cursor-not-allowed disabled:bg-background-subtle disabled:text-text-muted disabled:opacity-60",
            error && "border-danger hover:border-danger focus:border-danger focus:ring-danger/15",
            className,
          )}
          {...props}
          onChange={(event) => {
            setCount(event.target.value.length);
            props.onChange?.(event);
          }}
        />
        {error || hint || (showCount && props.maxLength) ? (
          <div className="flex items-start gap-3">
            {error ? (
              <span id={errorId} className="text-xs font-medium text-danger" role="alert">
                {error}
              </span>
            ) : hint ? (
              <span id={hintId} className="text-xs text-muted-foreground">
                {hint}
              </span>
            ) : null}
            {showCount && props.maxLength ? (
              <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                {valueLength}/{props.maxLength}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  },
);

Textarea.displayName = "Textarea";

export { Input, Textarea };
