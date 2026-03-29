import { forwardRef } from "react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "outline" | "ghost" | "destructive";
  size?: "sm" | "md" | "lg";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = "", variant = "default", size = "md", children, ...props }, ref) => {
    const base = "inline-flex items-center justify-center rounded-md font-medium transition-colors focus:outline-none disabled:opacity-50";
    const variants: Record<string, string> = {
      default: "bg-blue-600 text-white hover:bg-blue-500",
      outline: "border border-zinc-700 text-zinc-300 hover:bg-zinc-800",
      ghost: "text-zinc-400 hover:bg-zinc-800 hover:text-white",
      destructive: "bg-red-600 text-white hover:bg-red-500",
    };
    const sizes: Record<string, string> = {
      sm: "px-2.5 py-1 text-xs",
      md: "px-4 py-2 text-sm",
      lg: "px-6 py-3 text-base",
    };
    return (
      <button ref={ref} className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
