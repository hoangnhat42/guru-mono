"use client";

import { useState, useEffect } from "react";
import { LeftSidebar } from "@/components/layout/LeftSidebar";
import { Container, getContainers } from "@/lib/backend/api";
import {
  FiGlobe,
  FiExternalLink,
  FiClock,
  FiActivity,
  FiTrendingUp,
  FiMoreVertical,
} from "react-icons/fi";

type DeploymentStatus = "running" | "stopped" | "deploying" | "failed" | "exited";
type Environment = "PRODUCTION" | "STAGING" | "DEVELOPMENT";

interface Deployment {
  id: string;
  name: string;
  status: string;
  created: string;
  assignedPort: number | null;
  ports: Array<{ private: number; public: number; type: string }>;
  category?: string;
  environment?: Environment;
  deploymentUrl?: string;
  visits?: number;
  uptime?: number;
}

const statusConfig: Record<string, { label: string; color: string; bgColor: string; dotColor: string }> = {
  running: {
    label: "Running",
    color: "text-green-600",
    bgColor: "bg-green-50 border-green-200",
    dotColor: "bg-green-500",
  },
  stopped: {
    label: "Stopped",
    color: "text-gray-600",
    bgColor: "bg-gray-50 border-gray-200",
    dotColor: "bg-gray-400",
  },
  exited: {
    label: "Stopped",
    color: "text-gray-600",
    bgColor: "bg-gray-50 border-gray-200",
    dotColor: "bg-gray-400",
  },
  deploying: {
    label: "Deploying...",
    color: "text-orange-600",
    bgColor: "bg-orange-50 border-orange-200",
    dotColor: "bg-orange-500",
  },
  failed: {
    label: "Failed",
    color: "text-red-600",
    bgColor: "bg-red-50 border-red-200",
    dotColor: "bg-red-500",
  },
};

const environmentConfig: Record<Environment, { color: string; bgColor: string }> = {
  PRODUCTION: { color: "text-blue-600", bgColor: "bg-blue-50 border-blue-200" },
  STAGING: { color: "text-yellow-600", bgColor: "bg-yellow-50 border-yellow-200" },
  DEVELOPMENT: { color: "text-green-600", bgColor: "bg-green-50 border-green-200" },
};

const filterTabs = [
  { id: "all", label: "All" },
  { id: "running", label: "Running" },
  { id: "stopped", label: "Stopped" },
  { id: "deploying", label: "Deploying" },
  { id: "failed", label: "Failed" },
];

export default function DeploymentsPage() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState("all");

  useEffect(() => {
    const controller = new AbortController();
    fetchDeployments(controller.signal);
    return () => controller.abort();
  }, []);

  const fetchDeployments = async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const containers = await getContainers(signal);
      // Map containers to deployments with mock additional data
      const deploymentsData: Deployment[] = containers.map((container, index) => ({
        id: container.id,
        name: container.name,
        status: container.status,
        created: container.created,
        assignedPort: container.assignedPort,
        ports: container.ports,
        category: container.category,
        environment: (["PRODUCTION", "STAGING", "DEVELOPMENT"] as Environment[])[index % 3],
        deploymentUrl: container.status === "running"
          ? `${container.name.toLowerCase().replace(/\s+/g, "-")}.app.beguru.ai`
          : undefined,
        visits: 0,
        uptime: container.status === "running" ? 99 + Math.random() : 0,
      }));
      setDeployments(deploymentsData);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Failed to fetch deployments:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const getFilteredDeployments = () => {
    if (activeFilter === "all") return deployments;
    if (activeFilter === "stopped") {
      return deployments.filter((d) => d.status === "stopped" || d.status === "exited");
    }
    return deployments.filter((d) => d.status === activeFilter);
  };

  const getStatusCounts = () => {
    const counts: Record<string, number> = {
      all: deployments.length,
      running: deployments.filter((d) => d.status === "running").length,
      stopped: deployments.filter((d) => d.status === "stopped" || d.status === "exited").length,
      deploying: deployments.filter((d) => d.status === "deploying").length,
      failed: deployments.filter((d) => d.status === "failed").length,
    };
    return counts;
  };

  const formatTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffHours / 24);

    if (diffDays > 0) return `${diffDays}d ago`;
    if (diffHours > 0) return `${diffHours}h ago`;
    return "Just now";
  };

  const handleOpenDeployment = (deployment: Deployment) => {
    if (deployment.deploymentUrl) {
      window.open(`https://${deployment.deploymentUrl}`, "_blank");
    } else if (deployment.assignedPort) {
      window.open(`http://localhost:${deployment.assignedPort}`, "_blank");
    }
  };

  const filteredDeployments = getFilteredDeployments();
  const statusCounts = getStatusCounts();
  const runningCount = statusCounts.running;
  const totalCount = deployments.length;

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      {/* Left Sidebar */}
      <LeftSidebar />

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Ambient gradient background */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-1/2 -left-1/4 w-[800px] h-[800px] rounded-full bg-[var(--guru-accent)]/5 blur-[120px] animate-gradient" />
          <div className="absolute -bottom-1/4 -right-1/4 w-[600px] h-[600px] rounded-full bg-[var(--guru-mid)]/10 blur-[100px] animate-gradient animation-delay-2000" />
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto relative">
          <div className="max-w-7xl mx-auto px-6 py-8">
            {/* Header */}
            <div className="flex items-center justify-between mb-8">
              <h1 className="text-3xl font-bold text-foreground">My Deployments</h1>

              {/* Stats */}
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-3 px-4 py-3 glass rounded-xl">
                  <div className="w-10 h-10 rounded-lg bg-[var(--guru-accent)]/10 flex items-center justify-center">
                    <FiGlobe className="w-5 h-5 text-[var(--guru-accent)]" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-foreground">{totalCount}</p>
                    <p className="text-xs text-[var(--muted-foreground)]">Total Apps</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 px-4 py-3 glass rounded-xl">
                  <div className="w-10 h-10 rounded-lg bg-green-500/10 flex items-center justify-center">
                    <FiActivity className="w-5 h-5 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-foreground">{runningCount}</p>
                    <p className="text-xs text-[var(--muted-foreground)]">Running</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center gap-2 mb-6">
              {filterTabs.map((tab) => {
                const count = statusCounts[tab.id];
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveFilter(tab.id)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all duration-200 ${activeFilter === tab.id
                        ? "bg-[var(--guru-accent)] text-white shadow-lg shadow-[var(--guru-accent)]/25"
                        : "bg-[var(--glass-bg)] text-[var(--muted-foreground)] hover:bg-[var(--glass-bg-strong)] hover:text-[var(--foreground)]"
                      }`}
                  >
                    {tab.label} {count > 0 && `(${count})`}
                  </button>
                );
              })}
            </div>

            {/* Deployments Grid */}
            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="animate-pulse glass rounded-xl p-5">
                    <div className="flex items-start gap-3 mb-4">
                      <div className="w-12 h-12 rounded-xl bg-[var(--glass-bg)]" />
                      <div className="flex-1">
                        <div className="h-4 bg-[var(--glass-bg)] rounded mb-2 w-3/4" />
                        <div className="h-3 bg-[var(--glass-bg)] rounded w-full" />
                      </div>
                    </div>
                    <div className="h-3 bg-[var(--glass-bg)] rounded w-1/2 mb-3" />
                    <div className="h-3 bg-[var(--glass-bg)] rounded w-2/3" />
                  </div>
                ))}
              </div>
            ) : filteredDeployments.length === 0 ? (
              <div className="text-center py-16">
                <FiGlobe className="w-16 h-16 mx-auto text-[var(--muted-foreground)] mb-4" />
                <h3 className="text-lg font-medium text-foreground mb-2">No deployments found</h3>
                <p className="text-[var(--muted-foreground)]">
                  {activeFilter === "all"
                    ? "Create a project to get started with deployments"
                    : `No ${activeFilter} deployments at the moment`}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredDeployments.map((deployment) => {
                  const status = statusConfig[deployment.status] || statusConfig.stopped;
                  const environment = deployment.environment || "DEVELOPMENT";
                  const envConfig = environmentConfig[environment];

                  return (
                    <div
                      key={deployment.id}
                      className="glass rounded-xl p-5 hover:shadow-lg transition-all duration-200 cursor-pointer group"
                      onClick={() => handleOpenDeployment(deployment)}
                    >
                      {/* Header */}
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex items-start gap-3">
                          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] flex items-center justify-center text-white">
                            <FiGlobe className="w-6 h-6" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-foreground truncate group-hover:text-[var(--guru-accent)] transition-colors">
                              {deployment.name}
                            </h3>
                            <p className="text-xs text-[var(--muted-foreground)] line-clamp-2">
                              {deployment.category || "Next.js"} application
                            </p>
                          </div>
                        </div>
                        <button
                          className="p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)] rounded-lg hover:bg-[var(--glass-bg)] transition-colors"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <FiMoreVertical className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Status & Environment */}
                      <div className="flex items-center gap-2 mb-3">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${status.bgColor} ${status.color}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${status.dotColor}`} />
                          {status.label}
                        </span>
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium border ${envConfig.bgColor} ${envConfig.color}`}>
                          {environment}
                        </span>
                      </div>

                      {/* URL */}
                      {(deployment.deploymentUrl || deployment.assignedPort) && (
                        <div className="flex items-center gap-2 mb-4 text-[var(--guru-accent)]">
                          <FiExternalLink className="w-4 h-4" />
                          <span className="text-sm truncate">
                            {deployment.deploymentUrl || `localhost:${deployment.assignedPort}`}
                          </span>
                        </div>
                      )}

                      {/* Stats */}
                      <div className="flex items-center gap-4 text-xs text-[var(--muted-foreground)] pt-3 border-t border-[var(--glass-border)]">
                        <span className="flex items-center gap-1">
                          <FiClock className="w-3.5 h-3.5" />
                          {formatTimeAgo(deployment.created)}
                        </span>
                        {deployment.visits !== undefined && (
                          <span className="flex items-center gap-1">
                            <FiActivity className="w-3.5 h-3.5" />
                            {deployment.visits.toLocaleString()} visits
                          </span>
                        )}
                        {deployment.uptime !== undefined && deployment.uptime > 0 && (
                          <span className="flex items-center gap-1">
                            <FiTrendingUp className="w-3.5 h-3.5" />
                            {deployment.uptime.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
