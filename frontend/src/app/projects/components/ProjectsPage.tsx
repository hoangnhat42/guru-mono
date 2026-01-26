"use client";

import { useState } from "react";
import { ProjectPromptInterface } from "./ProjectPromptInterface";
import { ProjectsGrid } from "./ProjectsGrid";
import { ProjectsLayout } from "./ProjectsLayout";

export const ProjectsPage = () => {



  return (
    <ProjectsLayout>
      <ProjectPromptInterface />
      <div className="mt-16">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-2xl font-bold text-foreground mb-2">
              Your Projects
            </h2>
            <p className="text-gray-500 dark:text-gray-400">
              Manage and access your projects.
            </p>
          </div>
        </div>
        <ProjectsGrid />
      </div>
    </ProjectsLayout>
  );
};
