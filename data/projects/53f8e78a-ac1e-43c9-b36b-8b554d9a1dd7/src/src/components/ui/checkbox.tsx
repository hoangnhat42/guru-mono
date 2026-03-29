"use client";

import { forwardRef } from "react";
import { Check } from "lucide-react";

interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className = "", label, checked, onChange, ...props }, ref) => {
    return (
      <label className="flex items-center gap-2 cursor-pointer">
        <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
          checked ? "bg-blue-600 border-blue-600" : "border-zinc-600 bg-zinc-800"
        } ${className}`}>
          {checked && <Check size={12} className="text-white" />}
          <input
            ref={ref}
            type="checkbox"
            checked={checked}
            onChange={onChange}
            className="sr-only"
            {...props}
          />
        </div>
        {label && <span className="text-sm text-zinc-300">{label}</span>}
      </label>
    );
  }
);
Checkbox.displayName = "Checkbox";
