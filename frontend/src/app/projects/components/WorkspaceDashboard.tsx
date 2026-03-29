"use client";

import Link from "next/link";
import {
  ChevronLeft,
  Code2,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Home,
  Layers,
  Menu,
  Monitor,
  RefreshCw,
  Smartphone,
  Split,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useWorkspaceStore } from "@/features/workspace/store";
import { usePreviewStore } from "@/features/preview/store";
import { usePreview } from "@/features/preview/hooks/usePreview";
import { exportProject, getProject } from "@/lib/api/client";
import { PhaseBar } from "@/features/workspace/components/PhaseBar";
import { WorkspaceLayout } from "@/features/workspace/components/WorkspaceLayout";
import { ChatPanel } from "@/features/chat/components/ChatPanel";
import { LivePreviewPanel } from "@/features/preview/components/LivePreview";
import { LazyCodeEditor } from "@/features/editor/components/LazyCodeEditor";
import { useEffect, useState } from "react";

interface WorkspaceDashboardProps {
  containerId: string;
}

export const WorkspaceDashboard = ({
  containerId,
}: WorkspaceDashboardProps) => {
  const {
    sidebarOpen,
    viewMode,
    previewDevice,
    toggleSidebar,
    setViewMode,
    setPreviewDevice,
  } = useWorkspaceStore();

  const containerUrl = usePreviewStore((s) => s.containerUrl);
  const { refresh } = usePreview(containerId);
  const [isExporting, setIsExporting] = useState(false);
  const [projectPhase, setProjectPhase] = useState("planning");

  useEffect(() => {
    async function loadProject() {
      try {
        const project = await getProject(containerId);
        if (project.phase) {
          setProjectPhase(project.phase);
        }
      } catch {}
    }
    loadProject();
  }, [containerId]);

  const handleExternalLink = () => {
    if (containerUrl) {
      window.open(containerUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleExportCode = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const blob = await exportProject(containerId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nextjs-project-${containerId.slice(0, 8)}.zip`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      console.error("Export failed:", error);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex h-screen bg-black text-white relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-gray-900/50 via-black to-black" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-white/5 via-transparent to-transparent" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_right,_var(--tw-gradient-stops))] from-blue-900/10 via-transparent to-transparent" />

      <div className="flex flex-col w-full relative z-10">
        {/* Top toolbar */}
        <div className="h-14 bg-black/70 backdrop-blur-xl border-b border-gray-800/50 flex items-center justify-between px-4 relative">
          <div className="absolute inset-0 bg-gradient-to-r from-gray-700/5 via-transparent to-gray-700/5" />

          <div className="flex items-center gap-3 relative z-10">
            <Link
              href="/"
              className="flex items-center gap-3 text-white/90 hover:text-white transition-colors group"
            >
              <span
                className="text-lg bg-gradient-to-r from-white to-gray-300 bg-clip-text text-transparent"
                style={{ fontFamily: "XSpace, monospace" }}
              >
                DECEMBER
              </span>
            </Link>

            <div className="h-6 w-px bg-gray-700/50 mx-2" />

            <button
              onClick={toggleSidebar}
              className="flex items-center gap-2 text-white/70 hover:text-white transition-colors group"
            >
              <div className="w-7 h-7 bg-gray-800/60 backdrop-blur-sm border border-gray-700/50 rounded-lg flex items-center justify-center group-hover:bg-gray-700/60 group-hover:border-gray-600/50 transition-all shadow-sm">
                <Layers className="w-3.5 h-3.5" />
              </div>
              <div className="hidden sm:flex flex-col">
                <span className="text-sm font-medium">
                  {containerId.slice(0, 8)}
                </span>
                <span className="text-xs text-white/50">Next.js Project</span>
              </div>
              {sidebarOpen ? (
                <ChevronLeft className="w-4 h-4" />
              ) : (
                <Menu className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 text-sm text-white/60 relative z-10">
            <Link
              href="/"
              className="hover:text-white transition-colors flex items-center gap-1"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Projects</span>
            </Link>
            <span>/</span>
            <span className="text-white font-medium">
              {containerId.slice(0, 8)}
            </span>
          </div>

          <div className="flex items-center gap-2 relative z-10">
            {viewMode === "preview" && (
              <button
                onClick={() =>
                  setPreviewDevice(
                    previewDevice === "desktop" ? "mobile" : "desktop"
                  )
                }
                className="p-1.5 text-white/60 hover:text-white hover:bg-white/5 rounded-md transition-all backdrop-blur-sm"
                title={
                  previewDevice === "desktop"
                    ? "Switch to mobile view"
                    : "Switch to desktop view"
                }
              >
                {previewDevice === "desktop" ? (
                  <Monitor className="w-4 h-4" />
                ) : (
                  <Smartphone className="w-4 h-4" />
                )}
              </button>
            )}

            <div className="flex items-center gap-0.5 bg-gray-800/40 backdrop-blur-md rounded-lg p-0.5 border border-gray-700/40">
              <button
                onClick={() => setViewMode("preview")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  viewMode === "preview"
                    ? "bg-white/10 text-white shadow-sm backdrop-blur-sm"
                    : "text-white/60 hover:text-white/80 hover:bg-white/5"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Preview
              </button>
              <button
                onClick={() => setViewMode("editor")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  viewMode === "editor"
                    ? "bg-white/10 text-white shadow-sm backdrop-blur-sm"
                    : "text-white/60 hover:text-white/80 hover:bg-white/5"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                Code
              </button>
              <button
                onClick={() => setViewMode("split")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  viewMode === "split"
                    ? "bg-white/10 text-white shadow-sm backdrop-blur-sm"
                    : "text-white/60 hover:text-white/80 hover:bg-white/5"
                }`}
              >
                <Split className="w-3.5 h-3.5" />
                Split
              </button>
            </div>

            <div className="h-4 w-px bg-gray-700/40 mx-1" />

            <button
              onClick={refresh}
              className="p-1.5 text-white/60 hover:text-white hover:bg-white/5 rounded-md transition-all backdrop-blur-sm"
              disabled={!containerUrl}
              title="Refresh preview"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={handleExternalLink}
              className="p-1.5 text-white/60 hover:text-white hover:bg-white/5 rounded-md transition-all backdrop-blur-sm"
              disabled={!containerUrl}
              title="Open in new tab"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-gray-700/40 mx-1" />

            <button
              onClick={handleExportCode}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-800/40 hover:bg-gray-700/50 disabled:bg-gray-800/20 text-white/90 hover:text-white disabled:text-white/50 rounded-md text-xs font-medium transition-all border border-gray-700/40 hover:border-gray-600/50 backdrop-blur-md shadow-sm"
              title="Export project as ZIP"
            >
              {isExporting ? (
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white/90 rounded-full animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Export</span>
            </button>

            <button
              onClick={() =>
                toast("This feature is coming soon!", {
                  icon: "🙌",
                  duration: 1000,
                })
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white text-black hover:bg-gray-100 rounded-md text-xs font-medium transition-all shadow-sm hover:shadow-lg"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Deploy</span>
            </button>
          </div>
        </div>

        {/* Phase bar */}
        <PhaseBar projectId={containerId} initialPhase={projectPhase} />

        {/* Main content area */}
        <div className="flex-1 min-h-0">
          <WorkspaceLayout
            chatPanel={<ChatPanel containerId={containerId} />}
            editorPanel={<LazyCodeEditor containerId={containerId} />}
            previewPanel={<LivePreviewPanel containerId={containerId} />}
          />
        </div>
      </div>
    </div>
  );
};
