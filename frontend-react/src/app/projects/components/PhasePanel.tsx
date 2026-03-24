import { useState, useRef } from "react";
import { RequirementSummary } from "./RequirementSummary";
import { SpecViewer } from "./SpecViewer";
import { parseExcelFile } from "@/lib/excel";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Download,
  FileText,
  Lock,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "react-hot-toast";
import {
  ProjectPhase,
  ProjectDocument,
  completePhase,
  uploadDocument,
  deleteDocument,
  API_BASE_URL,
  getAuthHeaders,
} from "../../../lib/backend/api";

interface PhasePanelProps {
  containerId: string;
  phases: ProjectPhase[];
  documents: ProjectDocument[];
  onPhasesUpdate: (phases: ProjectPhase[]) => void;
  onDocumentsUpdate: (docs: ProjectDocument[]) => void;
  projectName?: string;
  projectCreatedAt?: string;
  /** Increment to trigger spec refetch (e.g. after chat generates new spec) */
  specRefreshKey?: number;
}

export const PhasePanel = ({
  containerId,
  phases,
  documents,
  onPhasesUpdate,
  onDocumentsUpdate,
  projectName,
  projectCreatedAt,
  specRefreshKey,
}: PhasePanelProps) => {
  const [expandedPhase, setExpandedPhase] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [completingPhase, setCompletingPhase] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCompletePhase = async (phaseKey: string) => {
    setCompletingPhase(phaseKey);
    try {
      const updatedPhases = await completePhase(containerId, phaseKey);
      onPhasesUpdate(updatedPhases);
      toast.success("Phase completed!");
    } catch (error) {
      toast.error("Failed to complete phase");
    } finally {
      setCompletingPhase(null);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("File too large (max 10MB)");
      return;
    }
    setIsUploading(true);
    try {
      let uploadFile = file;
      // Parse Excel files client-side and upload as text (server can't parse xlsx)
      const isExcel = /\.(xlsx|xls)$/i.test(file.name);
      if (isExcel) {
        const parsed = await parseExcelFile(file);
        const txtName = file.name.replace(/\.(xlsx|xls)$/i, ".parsed.txt");
        uploadFile = new File([parsed], txtName, { type: "text/plain" });
      }
      const doc = await uploadDocument(containerId, uploadFile);
      onDocumentsUpdate([doc, ...documents]);
      toast.success("Document uploaded!");
    } catch (error) {
      toast.error("Upload failed");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      await deleteDocument(containerId, docId);
      onDocumentsUpdate(documents.filter((d) => d.id !== docId));
    } catch {
      toast.error("Failed to delete");
    }
  };

  const handleDownloadDoc = async (doc: ProjectDocument) => {
    try {
      const response = await fetch(
        `${API_BASE_URL}/containers/${containerId}/documents/${doc.id}/download`,
        { headers: getAuthHeaders() }
      );
      if (!response.ok) throw new Error("Download failed");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.name;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      toast.error("Download failed");
    }
  };

  const StatusIcon = ({ status }: { status: string }) => {
    switch (status) {
      case "completed":
        return (
          <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
        );
      case "in_progress":
        return (
          <div className="w-6 h-6 rounded-full border-2 border-blue-500 flex items-center justify-center">
            <Circle className="w-2.5 h-2.5 text-blue-500 fill-blue-500 animate-pulse" />
          </div>
        );
      default:
        return (
          <div className="w-6 h-6 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
            <Lock className="w-3 h-3 text-gray-400" />
          </div>
        );
    }
  };

  const StatusBadge = ({ status }: { status: string }) => {
    const styles = {
      completed: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800",
      in_progress: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-400 dark:border-blue-800",
      locked: "bg-gray-50 text-gray-400 border-gray-200 dark:bg-gray-800/50 dark:text-gray-500 dark:border-gray-700",
    };
    const labels = {
      completed: "Completed",
      in_progress: "In Progress",
      locked: "Locked",
    };
    return (
      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${styles[status as keyof typeof styles] || styles.locked}`}>
        {labels[status as keyof typeof labels] || status}
      </span>
    );
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return "";
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "numeric",
      day: "numeric",
      year: "numeric",
    });
  };

  return (
    <div className="h-full bg-white/70 dark:bg-black/60 backdrop-blur-xl border-l border-r border-neutral-200 dark:border-gray-800/50 flex flex-col overflow-y-auto custom-scrollbar"
      style={{ width: "260px", minWidth: "260px" }}
    >
      {/* Project Header */}
      <div className="p-4 border-b border-neutral-200 dark:border-gray-800/30">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
              {projectName || "Untitled"}
            </h3>
            {projectCreatedAt && (
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Created {formatDate(projectCreatedAt)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Knowledge Base */}
      <div className="p-4 border-b border-neutral-200 dark:border-gray-800/30">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-gray-500" />
            <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
              Knowledge Base
            </span>
          </div>
        </div>

        {documents.length === 0 ? (
          <p className="text-xs text-gray-400 mb-2">No documents yet</p>
        ) : (
          <div className="space-y-1.5 mb-2">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-2 p-1.5 rounded-md bg-gray-50 dark:bg-gray-800/30 group"
              >
                <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                <span className="text-xs text-gray-600 dark:text-gray-400 truncate flex-1">
                  {doc.name}
                </span>
                <button
                  onClick={() => handleDownloadDoc(doc)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded transition-all"
                  title="Download"
                >
                  <Download className="w-3 h-3 text-blue-400" />
                </button>
                <button
                  onClick={() => handleDeleteDoc(doc.id)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-red-100 dark:hover:bg-red-900/30 rounded transition-all"
                  title="Delete"
                >
                  <X className="w-3 h-3 text-red-400" />
                </button>
              </div>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleUpload}
          accept=".pdf,.txt,.md,.doc,.docx,.csv,.json,.xlsx,.xls"
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-gray-300 dark:border-gray-700 hover:border-gray-400 dark:hover:border-gray-600 text-xs text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
        >
          {isUploading ? (
            <div className="w-3.5 h-3.5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
          ) : (
            <Plus className="w-3.5 h-3.5" />
          )}
          {isUploading ? "Uploading..." : "Add document"}
        </button>
      </div>

      {/* Phase Pipeline */}
      <div className="p-4">
        {phases.length === 0 ? (
          <div className="text-center py-8">
            <div className="w-10 h-10 mx-auto mb-3 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
              <Circle className="w-5 h-5 text-gray-400" />
            </div>
            <p className="text-xs text-gray-500">
              Send a message to start the generation pipeline
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {phases.map((phase) => {
              const isExpanded = expandedPhase === phase.phaseKey;
              const isCurrentPhase = phase.status === "in_progress";
              const isLocked = phase.status === "locked";

              return (
                <div
                  key={phase.phaseKey}
                  className={`rounded-xl border transition-all ${
                    isCurrentPhase
                      ? "border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-900/10 shadow-sm"
                      : phase.status === "completed"
                      ? "border-emerald-200/60 dark:border-emerald-800/30 bg-emerald-50/30 dark:bg-emerald-900/5"
                      : "border-gray-200/60 dark:border-gray-800/30 bg-gray-50/30 dark:bg-gray-800/10 opacity-60"
                  }`}
                >
                  <button
                    onClick={() => !isLocked && setExpandedPhase(isExpanded ? null : phase.phaseKey)}
                    disabled={isLocked}
                    className="w-full flex items-center gap-2.5 p-3 text-left"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    )}
                    <StatusIcon status={phase.status} />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium text-gray-900 dark:text-white truncate">
                        Phase {phase.phaseOrder}: {phase.phaseLabel}
                      </div>
                    </div>
                    <StatusBadge status={phase.status} />
                  </button>

                  {isExpanded && (
                    <div className="px-3 pb-3">
                      {phase.summary && phase.phaseKey === "ba" && phase.status === "completed" ? (
                        <RequirementSummary summary={phase.summary} />
                      ) : phase.summary ? (
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2 ml-10">
                          {phase.summary}
                        </p>
                      ) : null}

                      {isCurrentPhase && !phase.autoAdvance && (
                        <button
                          onClick={() => handleCompletePhase(phase.phaseKey)}
                          disabled={completingPhase === phase.phaseKey}
                          className="w-full ml-0 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-medium shadow-md shadow-blue-500/20 transition-all disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {completingPhase === phase.phaseKey ? "Completing..." : "Mark as Done"}
                        </button>
                      )}

                      {isCurrentPhase && phase.autoAdvance && (
                        <p className="text-[11px] text-blue-500 ml-10 italic">
                          Auto-completes when AI finishes
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* App Spec Viewer */}
      <SpecViewer containerId={containerId} refreshKey={specRefreshKey} />
    </div>
  );
};
