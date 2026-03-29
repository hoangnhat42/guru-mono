"use client";

import { Calendar, MoreHorizontal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deleteProject, getProjects } from "@/lib/api/client";

interface Project {
  id: string;
  name: string;
  projectType: string;
  phase: string;
  buildStatus: string;
  previewUrl: string | null;
  createdAt: string;
}

const phaseLabel: Record<string, string> = {
  planning: "Planning",
  frontend: "Frontend",
  backend_confirm: "Backend Plan",
  backend: "Backend",
  complete: "Complete",
};

const phaseColor: Record<string, string> = {
  planning: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  frontend: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  backend_confirm: "bg-purple-500/20 text-purple-400 border-purple-500/30",
  backend: "bg-purple-500/20 text-purple-400 border-purple-500/30",
  complete: "bg-green-500/20 text-green-400 border-green-500/30",
};

const buildStatusColor: Record<string, string> = {
  pending: "bg-gray-500/20 text-gray-400 border-gray-500/30",
  building: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  ready: "bg-green-500/20 text-green-400 border-green-500/30",
  error: "bg-red-500/20 text-red-400 border-red-500/30",
};

export const ProjectsGrid = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const fetchProjects = async () => {
    try {
      setError(null);
      const data = await getProjects();
      setProjects(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch projects");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(null);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleDeleteProject = async (project: Project) => {
    setActionLoading(project.id);
    try {
      await deleteProject(project.id);
      fetchProjects();
    } catch (error) {
      console.error("Failed to delete project:", error);
    } finally {
      setActionLoading(null);
      setDropdownOpen(null);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-2 border-white/20 border-t-white/60 rounded-full animate-spin" />
          <span className="text-white/70 font-medium">Loading projects...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-6">
        <div className="bg-red-500/10 backdrop-blur-md rounded-2xl border border-red-500/20 p-8 text-center shadow-xl max-w-md">
          <div className="text-red-400 text-xl font-semibold mb-2">
            Failed to load projects
          </div>
          <div className="text-white/60 mb-4">{error}</div>
          <button
            onClick={fetchProjects}
            className="px-6 py-3 bg-white text-black hover:bg-gray-100 rounded-lg transition-all duration-200 font-medium shadow-lg hover:shadow-xl cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="text-center py-16">
        <div className="max-w-md mx-auto">
          <div className="w-16 h-16 bg-white/5 backdrop-blur-sm rounded-2xl border border-white/10 flex items-center justify-center mx-auto mb-6">
            <svg
              className="w-8 h-8 text-white/50"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
              />
            </svg>
          </div>
          <h3 className="text-xl font-semibold text-white mb-3">
            No projects yet
          </h3>
          <p className="text-gray-400 mb-6">
            Use the prompt above to create your first project with AI
            assistance.
          </p>
          <button
            onClick={fetchProjects}
            className="px-6 py-3 bg-white/10 hover:bg-white/15 text-white border border-white/20 hover:border-white/30 rounded-lg transition-all duration-200 font-medium backdrop-blur-sm cursor-pointer"
          >
            Create Your First Project
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {projects.map((project) => (
        <div
          key={project.id}
          className="group relative bg-gray-900/60 hover:bg-gray-800/70 border border-gray-700/50 hover:border-gray-600/70 rounded-lg p-4 transition-all duration-200 backdrop-blur-sm"
        >
          <div className="flex items-center gap-4">
            <div className="relative flex-shrink-0">
              <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-blue-600 rounded-lg flex items-center justify-center shadow-sm">
                <span className="text-white font-bold text-sm">
                  {(project.name || "P").charAt(0).toUpperCase()}
                </span>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1">
                <h3 className="text-white font-medium text-base truncate">
                  {project.name || "Untitled Project"}
                </h3>
                {project.projectType && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-white/10 text-white/70 border border-white/10">
                    {project.projectType}
                  </span>
                )}
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                    phaseColor[project.phase] || "bg-gray-500/20 text-gray-400 border-gray-500/30"
                  }`}
                >
                  {phaseLabel[project.phase] || project.phase}
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                    buildStatusColor[project.buildStatus] || "bg-gray-500/20 text-gray-400 border-gray-500/30"
                  }`}
                >
                  {project.buildStatus}
                </span>
              </div>

              <div className="flex items-center gap-4 text-sm text-gray-400">
                <div className="flex items-center gap-1">
                  <Calendar className="w-4 h-4" />
                  <span>Created {formatDate(project.createdAt)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <a
                href={`/projects/${project.id}`}
                className="px-4 py-1.5 bg-gray-700/50 hover:bg-gray-600/60 text-white border border-gray-600/50 hover:border-gray-500/70 rounded-md text-sm font-medium transition-all duration-200 cursor-pointer"
              >
                Open Project
              </a>

              <div className="relative z-[9999]">
                <button
                  className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-700/50 rounded-md transition-all duration-200 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDropdownOpen(
                      dropdownOpen === project.id ? null : project.id
                    );
                  }}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {dropdownOpen === project.id && (
                  <div
                    ref={dropdownRef}
                    className="absolute right-0 top-full mt-1 w-36 bg-gray-800/90 backdrop-blur-xl border border-gray-600/30 rounded-lg shadow-xl z-[9999] py-1"
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteProject(project);
                      }}
                      disabled={actionLoading === project.id}
                      className="w-full text-left px-3 py-2 text-sm text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-all duration-200 flex items-center gap-2 disabled:opacity-50"
                    >
                      {actionLoading === project.id ? (
                        <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
