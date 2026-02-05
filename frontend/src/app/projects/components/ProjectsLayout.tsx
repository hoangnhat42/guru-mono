"use client";

import { ReactNode, useState } from "react";
import { LeftSidebar } from "@/components/layout/LeftSidebar";
import { CreateProjectModal } from "./CreateProjectModal";

interface ProjectsLayoutProps {
  children: ReactNode;
  refreshKey?: number;
  onProjectCreated?: () => void;
}

export const ProjectsLayout = ({ children, refreshKey = 0, onProjectCreated }: ProjectsLayoutProps) => {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const handleNewProject = () => {
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  const handleProjectCreated = (containerId: string) => {
    setIsModalOpen(false);
    onProjectCreated?.();
  };

  return (
    <div className="flex h-screen bg-background text-foreground transition-colors duration-300 overflow-hidden">
      {/* Left Sidebar */}
      <LeftSidebar onNewProject={handleNewProject} refreshKey={refreshKey} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Ambient gradient background */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-1/2 -left-1/4 w-[800px] h-[800px] rounded-full bg-[var(--guru-accent)]/5 blur-[120px] animate-gradient" />
          <div className="absolute -bottom-1/4 -right-1/4 w-[600px] h-[600px] rounded-full bg-[var(--guru-mid)]/10 blur-[100px] animate-gradient animation-delay-2000" />
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto relative">
          <div className="max-w-4xl mx-auto px-6 py-12">{children}</div>
        </div>
      </div>

      {/* Create Project Modal */}
      <CreateProjectModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onProjectCreated={handleProjectCreated}
      />
    </div>
  );
};
