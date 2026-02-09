"use client";

import { Code, ExternalLink, Play, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { motion } from "framer-motion";
import {
  Container,
  deleteContainer,
  startContainer,
  stopContainer,
  API_BASE_URL,
} from "../../../lib/backend/api";

interface ProjectCardProps {
  container: Container;
  onStatusChange: () => void;
}

export const ProjectCard = ({
  container,
  onStatusChange,
}: ProjectCardProps) => {
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const isRunning = container.status === "running";

  const handleToggleStatus = async () => {
    setIsLoading(true);
    try {
      if (isRunning) {
        await stopContainer(container.id);
      } else {
        await startContainer(container.id);
      }
      onStatusChange();
    } catch (error) {
      console.error("Failed to toggle container status:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await deleteContainer(container.id);
      onStatusChange();
    } catch (error) {
      console.error("Failed to delete container:", error);
    } finally {
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const getProjectName = () => {
    const baseName =
      container.name?.replace("/", "") || `project-${container.id.slice(0, 8)}`;
    return baseName.length > 20 ? baseName.substring(0, 20) + "..." : baseName;
  };

  return (
    <motion.div 
      className="group relative glass rounded-xl border border-[var(--glass-border)] p-6 hover:bg-[var(--glass-bg-strong)] hover:border-[var(--guru-accent)]/30 transition-all duration-300 hover-glow"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-[var(--guru-accent)]/5 via-transparent to-[var(--guru-glow)]/5 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"></div>

      <div className="relative z-10">
        <div className="flex items-start justify-between mb-6">
          <div className="relative">
            <img
              className="w-12 h-12 rounded-lg shadow-lg"
              src="/logo-no-text-light.png"
              alt="Project Icon"
            />
            <div
              className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[var(--background)] shadow-lg ${isRunning ? "bg-emerald-400" : "bg-[var(--muted-foreground)]"
                }`}
            ></div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 glass-subtle rounded-full px-3 py-1.5 border border-[var(--glass-border)]">
              <div
                className={`w-2 h-2 rounded-full ${isRunning ? "bg-emerald-400 animate-pulse" : "bg-[var(--muted-foreground)]"
                  }`}
              ></div>
              <span className="text-xs text-[var(--foreground)] font-medium">
                {isRunning ? "Running" : "Stopped"}
              </span>
            </div>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              disabled={isDeleting}
              className="p-2 text-[var(--muted-foreground)] hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all duration-200 border border-transparent hover:border-red-500/20 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mb-6">
          <h3
            className="text-lg font-semibold text-[var(--foreground)] mb-2 truncate"
            title={
              container.name?.replace("/", "") ||
              `project-${container.id.slice(0, 8)}`
            }
          >
            {getProjectName()}
          </h3>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-1.5 h-1.5 bg-[var(--guru-glow)] rounded-full"></div>
            <p className="text-sm text-[var(--muted-foreground)] font-medium">
              Next.js Application
            </p>
          </div>
          <p className="text-xs text-[var(--muted-foreground)]">
            Created {formatDate(container.created)}
          </p>
        </div>

        {container.assignedPort && (
          <div className="mb-6 glass-subtle rounded-lg px-3 py-2 border border-[var(--glass-border)]">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[var(--muted-foreground)]">Port</span>
              <span className="text-xs font-mono text-[var(--foreground)]">
                :{container.assignedPort}
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleStatus}
              disabled={isLoading}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-200 backdrop-blur-sm border ${isRunning
                  ? "bg-red-500/10 hover:bg-red-500/20 text-red-300 border-red-500/20 hover:border-red-400/30"
                  : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/20 hover:border-emerald-400/30"
                } ${isLoading ? "opacity-50 cursor-not-allowed" : "hover:scale-105"
                }`}
            >
              {isLoading ? (
                <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin"></div>
              ) : isRunning ? (
                <Square className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {isRunning ? "Stop" : "Start"}
            </button>

            {isRunning && (
              <a
                href={`/projects/${container.id}`}
                className="flex items-center gap-2 px-3 py-2 btn-glass text-[var(--foreground)] rounded-lg text-xs font-medium transition-all duration-200 hover:scale-105"
              >
                <Code className="w-3.5 h-3.5" />
                Open
              </a>
            )}
          </div>

          {container.url && isRunning && (
            <a
              href={`${API_BASE_URL}/containers/${container.id}/preview`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] btn-glass rounded-lg transition-all duration-200 hover:scale-105"
              title="Open in new tab"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {showDeleteConfirm && (
        <div className="absolute inset-0 bg-[var(--background)]/80 backdrop-blur-md rounded-xl flex items-center justify-center z-20">
          <div className="glass-strong rounded-xl p-6 border border-[var(--glass-border)] shadow-xl max-w-xs w-full mx-4">
            <h4 className="text-lg font-semibold text-[var(--foreground)] mb-3">
              Delete Project?
            </h4>
            <p className="text-sm text-[var(--muted-foreground)] mb-6">
              This action cannot be undone. All project data will be permanently
              removed.
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 border border-red-500/30 rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer"
              >
                {isDeleting ? (
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                Delete
              </button>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 px-4 py-2 btn-glass text-[var(--muted-foreground)] hover:text-[var(--foreground)] rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
