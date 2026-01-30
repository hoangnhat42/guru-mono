"use client";

import { forwardRef, ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface GlassButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Button style variant */
  variant?: "glass" | "gradient" | "ghost" | "outline";
  /** Button size */
  size?: "sm" | "md" | "lg" | "icon";
  /** Enable glow pulse animation */
  glowPulse?: boolean;
  /** Loading state */
  isLoading?: boolean;
}

/**
 * GlassButton - A premium glassmorphism button component
 *
 * Features:
 * - Multiple variants: glass, gradient, ghost, outline
 * - Neon ring hover effect
 * - Glow pulse animation for AI elements
 * - Loading state with shimmer effect
 */
export const GlassButton = forwardRef<HTMLButtonElement, GlassButtonProps>(
  (
    {
      className,
      variant = "glass",
      size = "md",
      glowPulse = false,
      isLoading = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const variantClasses = {
      glass: "btn-glass hover:bg-[var(--glass-bg-strong)]",
      gradient:
        "btn-gradient text-white font-medium shadow-lg",
      ghost:
        "bg-transparent border-transparent hover:bg-[var(--glass-bg)] hover:border-[var(--glass-border)]",
      outline:
        "bg-transparent border border-[var(--guru-accent)] text-[var(--guru-accent)] hover:bg-[var(--guru-accent)]/10",
    };

    const sizeClasses = {
      sm: "px-3 py-1.5 text-sm rounded-lg",
      md: "px-4 py-2 text-sm rounded-xl",
      lg: "px-6 py-3 text-base rounded-xl",
      icon: "p-2 rounded-xl aspect-square",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(
          "inline-flex items-center justify-center gap-2",
          "font-medium transition-all duration-300",
          "focus-glow cursor-pointer",
          "disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none",
          variantClasses[variant],
          sizeClasses[size],
          glowPulse && "animate-glow-pulse",
          isLoading && "animate-shimmer",
          className
        )}
        {...props}
      >
        {isLoading ? (
          <>
            <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            <span className="opacity-70">Loading...</span>
          </>
        ) : (
          children
        )}
      </button>
    );
  }
);

GlassButton.displayName = "GlassButton";

export default GlassButton;
