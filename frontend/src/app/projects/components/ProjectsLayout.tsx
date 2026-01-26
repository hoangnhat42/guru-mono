"use client";

import Link from "next/link";
import { ReactNode } from "react";

interface ProjectsLayoutProps {
  children: ReactNode;
}

export const ProjectsLayout = ({ children }: ProjectsLayoutProps) => {
  return (
    <div className="min-h-screen bg-black text-white">
      <div className="relative">
        <nav className="border-b border-gray-800/50 backdrop-blur-xl bg-black/80 sticky top-0 z-50">
          <div className="max-w-7xl mx-auto px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Link
                  href="/"
                  className="text-lg bg-gradient-to-r from-white to-gray-300 bg-clip-text text-transparent hover:opacity-80 transition-opacity cursor-pointer"
                  style={{ fontFamily: "XSpace, monospace" }}
                >
                  DECEMBER
                </Link>
              </div>

              <div className="flex items-center gap-4">
                <Link
                  style={{ fontFamily: "Suisse" }}
                  href="/"
                  className="text-white transition-colors text-sm font-medium"
                >
                  Projects
                </Link>
              </div>
            </div>
          </div>
        </nav>

        <div className="max-w-4xl mx-auto px-6 py-20">{children}</div>
      </div>
    </div>
  );
};
