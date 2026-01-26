"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

interface ProjectsLayoutProps {
  children: ReactNode;
}

export const ProjectsLayout = ({ children }: ProjectsLayoutProps) => {
  return (
    <div className="min-h-screen bg-background text-foreground transition-colors duration-300">
      <div className="relative">
        <nav className="border-b border-gray-200/50 dark:border-gray-800/50 backdrop-blur-xl bg-background/80 sticky top-0 z-50">
          <div className="max-w-7xl mx-auto px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src='/guru-text.png'
                  alt='Guru'
                  className='transition-all duration-300 cursor-pointer'
                  style={{
                    objectFit: 'contain',
                    width: '100px',
                    height: '40px',
                  }}
                />
              </div>

              <div className="flex items-center gap-4">
                <Link
                  style={{ fontFamily: "Suisse" }}
                  href="/"
                  className="text-foreground transition-colors text-sm font-medium"
                >
                  Projects
                </Link>
                <ThemeToggle />
              </div>
            </div>
          </div>
        </nav>

        <div className="max-w-4xl mx-auto px-6 py-20">{children}</div>
      </div>
    </div>
  );
};
