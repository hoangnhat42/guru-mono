"use client";

import { forwardRef, InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface GlassInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Enable glow line animation on focus */
  glowLine?: boolean;
  /** Input variant */
  variant?: "default" | "filled";
  /** Error state */
  error?: boolean;
  /** Left icon/element */
  leftElement?: React.ReactNode;
  /** Right icon/element */
  rightElement?: React.ReactNode;
}

/**
 * GlassInput - A premium glassmorphism input component
 *
 * Features:
 * - Frosted glass background with blur
 * - Animated glow line on focus
 * - Support for left/right elements (icons)
 * - Error state styling
 */
export const GlassInput = forwardRef<HTMLInputElement, GlassInputProps>(
  (
    {
      className,
      glowLine = true,
      variant = "default",
      error = false,
      leftElement,
      rightElement,
      ...props
    },
    ref
  ) => {
    const variantClasses = {
      default: "bg-[var(--glass-bg)]",
      filled: "bg-[var(--glass-bg-strong)]",
    };

    return (
      <div
        className={cn(
          "relative flex items-center rounded-xl",
          glowLine && "input-glow-line",
          error && "ring-2 ring-red-500/50"
        )}
      >
        {leftElement && (
          <div className="absolute left-3 text-[var(--muted-foreground)] pointer-events-none">
            {leftElement}
          </div>
        )}
        <input
          ref={ref}
          className={cn(
            "w-full px-4 py-3 rounded-xl",
            "input-glass",
            variantClasses[variant],
            "text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]",
            leftElement && "pl-10",
            rightElement && "pr-10",
            className
          )}
          {...props}
        />
        {rightElement && (
          <div className="absolute right-3 text-[var(--muted-foreground)]">
            {rightElement}
          </div>
        )}
      </div>
    );
  }
);

GlassInput.displayName = "GlassInput";

export interface GlassTextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Enable glow line animation on focus */
  glowLine?: boolean;
  /** Textarea variant */
  variant?: "default" | "filled";
  /** Error state */
  error?: boolean;
}

/**
 * GlassTextarea - A premium glassmorphism textarea component
 */
export const GlassTextarea = forwardRef<
  HTMLTextAreaElement,
  GlassTextareaProps
>(({ className, glowLine = true, variant = "default", error = false, ...props }, ref) => {
  const variantClasses = {
    default: "bg-[var(--glass-bg)]",
    filled: "bg-[var(--glass-bg-strong)]",
  };

  return (
    <div
      className={cn(
        "relative rounded-xl",
        glowLine && "input-glow-line",
        error && "ring-2 ring-red-500/50"
      )}
    >
      <textarea
        ref={ref}
        className={cn(
          "w-full px-4 py-3 rounded-xl resize-none",
          "input-glass",
          variantClasses[variant],
          "text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]",
          "custom-scrollbar",
          className
        )}
        {...props}
      />
    </div>
  );
});

GlassTextarea.displayName = "GlassTextarea";

export default GlassInput;
