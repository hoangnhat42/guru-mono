"use client";

import { forwardRef, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface GradientTextProps extends HTMLAttributes<HTMLSpanElement> {
  /** Gradient style variant */
  variant?: "accent" | "main" | "glow";
  /** Enable text animation */
  animate?: boolean;
  /** HTML element to render */
  as?: "span" | "h1" | "h2" | "h3" | "h4" | "p";
}

/**
 * GradientText - A premium gradient text component
 *
 * Features:
 * - Multiple gradient variants matching GURU palette
 * - Animated gradient shift option
 * - Flexible element rendering
 */
export const GradientText = forwardRef<HTMLSpanElement, GradientTextProps>(
  ({ className, variant = "accent", animate = false, as = "span", children, ...props }, ref) => {
    const variantClasses = {
      accent: "bg-gradient-to-r from-[#3137B1] via-[#4F5BD5] to-[#6B73E8]",
      main: "bg-gradient-to-r from-[#11162A] via-[#242E6F] to-[#3137B1]",
      glow: "bg-gradient-to-r from-[#4F5BD5] via-[#6B73E8] to-[#4F5BD5]",
    };

    const Component = as;

    return (
      <Component
        ref={ref as any}
        className={cn(
          "bg-clip-text text-transparent",
          variantClasses[variant],
          animate && "animate-gradient bg-[length:200%_auto]",
          className
        )}
        {...props}
      >
        {children}
      </Component>
    );
  }
);

GradientText.displayName = "GradientText";

export default GradientText;
