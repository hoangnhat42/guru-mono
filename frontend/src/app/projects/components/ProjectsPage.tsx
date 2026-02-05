"use client";

import { useState } from "react";
import { ProjectTemplateSelection } from "./ProjectTemplateSelection";
import { ProjectsLayout } from "./ProjectsLayout";

export const ProjectsPage = () => {
  const [refreshKey, setRefreshKey] = useState(0);

  const handleProjectCreated = () => {
    setRefreshKey((prev) => prev + 1);
  };

  return (
    <ProjectsLayout refreshKey={refreshKey} onProjectCreated={handleProjectCreated}>
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-full max-w-4xl">
          <ProjectTemplateSelection onProjectCreated={handleProjectCreated} />
        </div>
      </div>
    </ProjectsLayout>
  );
};
