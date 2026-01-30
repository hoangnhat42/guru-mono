"use client";

import { forwardRef, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  /** Glass effect intensity: subtle, default, strong */
  variant?: "subtle" | "default" | "strong";
  /** Enable gradient border effect */
  gradientBorder?: boolean;
  /** Enable noise texture overlay */
  noise?: boolean;
  /** Enable hover glow effect */
  hoverGlow?: boolean;
  /** Enable float animation */
  float?: boolean;
}

/**
 * GlassCard - A premium glassmorphism card component
 * 
 * Features:
 * - Configurable blur intensity (subtle, default, strong)
 * - Optional gradient border with accent colors
 * - Noise texture overlay for premium depth
 * - Hover glow and float animations
 */
export const GlassCard = forwardRef<HTMLDivElement, GlassCardProps>(
  (
    {
      className,
      variant = "default",
      gradientBorder = false,
      noise = false,
      hoverGlow = false,
      float = false,
      children,
      ...props
    },
    ref
  ) => {
    const variantClasses = {
      subtle: "glass-subtle",
      default: "glass",
      strong: "glass-strong",
    };

    return (
      <div
        ref={ref}
        className={cn(
          "rounded-2xl",
          variantClasses[variant],
          gradientBorder && "gradient-border",
          noise && "noise-overlay",
          hoverGlow && "hover-glow",
          float && "animate-float",
          "transition-all duration-300 ease-out",
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

GlassCard.displayName = "GlassCard";

export default GlassCard;
