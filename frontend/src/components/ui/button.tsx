import * as React from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "default"
    | "primary"
    | "secondary"
    | "outline"
    | "destructive"
    | "ghost"
    | "glass";
  size?: "sm" | "md" | "lg" | "icon";
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      isLoading = false,
      leftIcon,
      rightIcon,
      children,
      disabled,
      ...props
    },
    ref,
  ) => {
    // Ação principal em tinta escura (como na landing e na Visão geral); o laranja
    // fica para dados, marcadores e links. Formato pílula em todos os tamanhos.
    const variants = {
      default:
        "bg-foreground text-background shadow-sm hover:opacity-90 active:opacity-85",
      primary:
        "bg-foreground text-background shadow-sm hover:opacity-90 active:opacity-85",
      secondary:
        "border border-border bg-card text-foreground hover:bg-secondary",
      outline:
        "border border-border bg-card text-foreground hover:bg-secondary",
      destructive:
        "bg-danger text-white shadow-sm hover:bg-danger/90 active:bg-danger/85",
      ghost:
        "text-muted-foreground hover:bg-secondary hover:text-foreground",
      glass:
        "border border-border bg-card text-card-foreground hover:bg-secondary",
    };

    const sizes = {
      sm: "h-9 gap-1.5 px-3.5 text-[13px] rounded-full",
      md: "h-10 gap-2 px-4 text-sm rounded-full",
      lg: "h-12 gap-2.5 px-6 text-base rounded-full",
      icon: "h-10 w-10 p-0 rounded-full",
    };

    return (
      <button
        ref={ref}
        disabled={isLoading || disabled}
        className={cn(
          "inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-all duration-150 ease-out cursor-pointer",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed",
          "active:scale-[0.98]",
          variants[variant],
          sizes[size],
          className,
        )}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            {leftIcon && <span className="flex shrink-0">{leftIcon}</span>}
            {children}
            {rightIcon && <span className="flex shrink-0">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  },
);

Button.displayName = "Button";

export { Button };
