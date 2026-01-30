"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserMenu } from "@/components/auth/UserMenu";

interface ProjectsLayoutProps {
  children: ReactNode;
}

export const ProjectsLayout = ({ children }: ProjectsLayoutProps) => {
  return (
    <div className="min-h-screen bg-background text-foreground transition-colors duration-300">
      {/* Ambient gradient background for dark mode */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-1/2 -left-1/4 w-[800px] h-[800px] rounded-full bg-[var(--guru-accent)]/5 blur-[120px] animate-gradient" />
        <div className="absolute -bottom-1/4 -right-1/4 w-[600px] h-[600px] rounded-full bg-[var(--guru-mid)]/10 blur-[100px] animate-gradient animation-delay-2000" />
      </div>

      <div className="relative">
        {/* Glassmorphism Navigation */}
        <nav className="glass-strong sticky top-0 z-50 border-b border-[var(--glass-border)]">
          <div className="max-w-7xl mx-auto px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src='/guru-text.png'
                  alt='Guru'
                  className='transition-all duration-300 cursor-pointer hover:opacity-80'
                  style={{
                    objectFit: 'contain',
                    width: '100px',
                    height: '40px',
                  }}
                />
              </div>

              <div className="flex items-center gap-4">
                <ThemeToggle />
                <UserMenu />
              </div>
            </div>
          </div>
          
          {/* Gradient border glow at bottom of nav */}
          <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[var(--guru-accent)]/30 to-transparent" />
        </nav>

        <div className="max-w-4xl mx-auto px-6 py-20">{children}</div>
      </div>
    </div>
  );
};
