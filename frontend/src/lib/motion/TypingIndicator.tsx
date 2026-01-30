"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface TypingIndicatorProps {
  /** Custom class name */
  className?: string;
  /** Size variant */
  size?: "sm" | "md" | "lg";
  /** Enable glow particles effect */
  particles?: boolean;
}

/**
 * TypingIndicator - AI typing/thinking indicator with glowing particles
 *
 * Features:
 * - Animated bouncing dots
 * - Optional glowing particle effects
 * - Multiple size variants
 */
export const TypingIndicator = ({
  className,
  size = "md",
  particles = true,
}: TypingIndicatorProps) => {
  const sizeClasses = {
    sm: "w-1.5 h-1.5",
    md: "w-2 h-2",
    lg: "w-2.5 h-2.5",
  };

  const gapClasses = {
    sm: "gap-1",
    md: "gap-1.5",
    lg: "gap-2",
  };

  return (
    <div
      className={cn(
        "flex items-center",
        gapClasses[size],
        className
      )}
    >
      {particles && (
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          {[...Array(3)].map((_, i) => (
            <motion.div
              key={i}
              className="absolute w-1 h-1 rounded-full bg-[var(--guru-glow)]"
              style={{
                left: `${20 + i * 30}%`,
                top: "50%",
              }}
              animate={{
                y: [-8, 8, -8],
                opacity: [0.3, 0.8, 0.3],
                scale: [0.8, 1.2, 0.8],
              }}
              transition={{
                duration: 2,
                repeat: Infinity,
                delay: i * 0.3,
                ease: "easeInOut",
              }}
            />
          ))}
        </div>
      )}
      
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className={cn(
            "rounded-full bg-[var(--guru-accent)]",
            sizeClasses[size]
          )}
          animate={{
            y: [0, -4, 0],
            opacity: [0.4, 1, 0.4],
          }}
          transition={{
            duration: 1.4,
            repeat: Infinity,
            delay: i * 0.2,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
};

interface AIThinkingProps {
  /** Custom class name */
  className?: string;
  /** Loading text */
  text?: string;
}

/**
 * AIThinking - A full thinking indicator with text and animation
 */
export const AIThinking = ({
  className,
  text = "Thinking",
}: AIThinkingProps) => {
  return (
    <div
      className={cn(
        "flex items-center gap-3 px-4 py-3 rounded-xl",
        "glass",
        className
      )}
    >
      <div className="relative flex items-center justify-center w-8 h-8">
        {/* Outer glow ring */}
        <motion.div
          className="absolute inset-0 rounded-full bg-[var(--guru-accent)]/20"
          animate={{
            scale: [1, 1.3, 1],
            opacity: [0.5, 0.2, 0.5],
          }}
          transition={{
            duration: 2,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        />
        
        {/* Inner pulsing circle */}
        <motion.div
          className="w-4 h-4 rounded-full bg-gradient-to-r from-[var(--guru-accent)] to-[var(--guru-glow)]"
          animate={{
            scale: [1, 1.1, 1],
          }}
          transition={{
            duration: 1,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        />
      </div>
      
      <span className="text-sm text-[var(--muted-foreground)]">
        {text}
        <motion.span
          animate={{ opacity: [0, 1, 0] }}
          transition={{ duration: 1.5, repeat: Infinity }}
        >
          ...
        </motion.span>
      </span>
    </div>
  );
};

interface PulsingDotProps {
  /** Custom class name */
  className?: string;
  /** Dot color (CSS color value) */
  color?: string;
  /** Size in pixels */
  size?: number;
}

/**
 * PulsingDot - A simple pulsing dot indicator
 */
export const PulsingDot = ({
  className,
  color = "var(--guru-accent)",
  size = 8,
}: PulsingDotProps) => {
  return (
    <div className={cn("relative", className)} style={{ width: size, height: size }}>
      <motion.div
        className="absolute inset-0 rounded-full"
        style={{ backgroundColor: color }}
        animate={{
          scale: [1, 1.5, 1],
          opacity: [0.7, 0.3, 0.7],
        }}
        transition={{
          duration: 2,
          repeat: Infinity,
          ease: "easeInOut",
        }}
      />
      <div
        className="absolute inset-0 rounded-full"
        style={{ backgroundColor: color }}
      />
    </div>
  );
};

export default TypingIndicator;
