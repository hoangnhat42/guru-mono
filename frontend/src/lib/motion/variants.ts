"use client";

import { Variants, Transition } from "framer-motion";

/**
 * GURU Motion Design System
 *
 * Spring-based animations optimized for performance (GPU-accelerated).
 * All animations use transform and opacity to avoid layout thrash.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Transition Presets
// ═══════════════════════════════════════════════════════════════════════════

export const springTransition: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 30,
};

export const springBouncy: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 25,
};

export const springGentle: Transition = {
  type: "spring",
  stiffness: 200,
  damping: 35,
};

export const easeTransition: Transition = {
  type: "tween",
  ease: [0.4, 0, 0.2, 1],
  duration: 0.3,
};

export const smoothTransition: Transition = {
  type: "tween",
  ease: "easeInOut",
  duration: 0.4,
};

// ═══════════════════════════════════════════════════════════════════════════
// Animation Variants
// ═══════════════════════════════════════════════════════════════════════════

/** Fade in from below - ideal for messages and cards */
export const fadeInUp: Variants = {
  initial: {
    opacity: 0,
    y: 20,
  },
  animate: {
    opacity: 1,
    y: 0,
    transition: springTransition,
  },
  exit: {
    opacity: 0,
    y: -10,
    transition: easeTransition,
  },
};

/** Fade in from above - ideal for dropdowns */
export const fadeInDown: Variants = {
  initial: {
    opacity: 0,
    y: -10,
  },
  animate: {
    opacity: 1,
    y: 0,
    transition: springTransition,
  },
  exit: {
    opacity: 0,
    y: -10,
    transition: easeTransition,
  },
};

/** Scale in - ideal for modals and popovers */
export const scaleIn: Variants = {
  initial: {
    opacity: 0,
    scale: 0.95,
  },
  animate: {
    opacity: 1,
    scale: 1,
    transition: springBouncy,
  },
  exit: {
    opacity: 0,
    scale: 0.95,
    transition: easeTransition,
  },
};

/** Slide in from left - ideal for sidebars */
export const slideInLeft: Variants = {
  initial: {
    opacity: 0,
    x: -20,
  },
  animate: {
    opacity: 1,
    x: 0,
    transition: springTransition,
  },
  exit: {
    opacity: 0,
    x: -20,
    transition: easeTransition,
  },
};

/** Slide in from right - ideal for panels */
export const slideInRight: Variants = {
  initial: {
    opacity: 0,
    x: 20,
  },
  animate: {
    opacity: 1,
    x: 0,
    transition: springTransition,
  },
  exit: {
    opacity: 0,
    x: 20,
    transition: easeTransition,
  },
};

/** Staggered children animation */
export const staggerContainer: Variants = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.05,
      delayChildren: 0.1,
    },
  },
  exit: {
    transition: {
      staggerChildren: 0.03,
      staggerDirection: -1,
    },
  },
};

/** Staggered fade in for list items */
export const staggerItem: Variants = {
  initial: {
    opacity: 0,
    y: 10,
  },
  animate: {
    opacity: 1,
    y: 0,
    transition: springGentle,
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.15 },
  },
};

/** Chat message animation - user messages */
export const messageUser: Variants = {
  initial: {
    opacity: 0,
    x: 20,
    scale: 0.95,
  },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: springTransition,
  },
};

/** Chat message animation - AI messages */
export const messageAI: Variants = {
  initial: {
    opacity: 0,
    x: -20,
    scale: 0.95,
  },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: springTransition,
  },
};

/** Glow pulse for AI elements */
export const glowPulse: Variants = {
  initial: {
    boxShadow: "0 0 20px rgba(79, 91, 213, 0.3)",
  },
  animate: {
    boxShadow: [
      "0 0 20px rgba(79, 91, 213, 0.3)",
      "0 0 40px rgba(79, 91, 213, 0.5)",
      "0 0 20px rgba(79, 91, 213, 0.3)",
    ],
    transition: {
      duration: 3,
      repeat: Infinity,
      ease: "easeInOut",
    },
  },
};

/** Hover lift effect for cards */
export const hoverLift = {
  rest: {
    y: 0,
    boxShadow: "var(--glass-shadow)",
  },
  hover: {
    y: -4,
    boxShadow: "var(--glass-shadow-lg)",
    transition: springTransition,
  },
};

/** Button press effect */
export const buttonPress = {
  rest: { scale: 1 },
  pressed: { scale: 0.98 },
  hover: { scale: 1.02 },
};

/** Staggered chunk container for message reveal */
export const chunkContainer: Variants = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.12,
      delayChildren: 0.08,
    },
  },
};

/** Individual chunk fade-in + slide-up */
export const chunkItem: Variants = {
  initial: {
    opacity: 0,
    y: 12,
    filter: "blur(4px)",
  },
  animate: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: {
      type: "spring",
      stiffness: 260,
      damping: 28,
    },
  },
};
