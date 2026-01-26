"use client";

import { useState } from "react";
import { ProjectTemplateSelection } from "./ProjectTemplateSelection";
import { ProjectsGrid } from "./ProjectsGrid";
import { ProjectsLayout } from "./ProjectsLayout";

export const ProjectsPage = () => {
  const [refreshKey, setRefreshKey] = useState(0);

  const handleProjectCreated = () => {
    setRefreshKey((prev) => prev + 1);
  };

  return (
    <ProjectsLayout>
      <ProjectTemplateSelection onProjectCreated={handleProjectCreated} />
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
        <ProjectsGrid key={refreshKey} />
      </div>
    </ProjectsLayout>
  );
};
