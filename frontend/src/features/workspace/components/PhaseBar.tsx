"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import {
  CheckCircle,
  MessageSquare,
  Code2,
  Database,
  Rocket,
  ChevronRight,
} from "lucide-react";
import {
  confirmPlan,
  requestBackend,
  confirmBackend,
  completeProject,
} from "@/lib/api/client";

interface PhaseBarProps {
  projectId: string;
  initialPhase: string;
}

const PHASES = [
  { key: "planning", label: "Planning", icon: MessageSquare },
  { key: "frontend", label: "Frontend", icon: Code2 },
  { key: "backend_confirm", label: "Backend Plan", icon: Database },
  { key: "backend", label: "Backend", icon: Database },
  { key: "complete", label: "Complete", icon: Rocket },
];

export function PhaseBar({ projectId, initialPhase }: PhaseBarProps) {
  const [phase, setPhase] = useState(initialPhase);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const currentIndex = PHASES.findIndex((p) => p.key === phase);

  const handlePhaseAction = async () => {
    setIsTransitioning(true);
    try {
      let newPhase: string;
      switch (phase) {
        case "planning":
          await confirmPlan(projectId);
          newPhase = "frontend";
          toast.success("Plan confirmed! AI will now generate frontend code.");
          break;
        case "frontend":
          await requestBackend(projectId);
          newPhase = "backend_confirm";
          toast.success("Backend requested! AI will propose the API structure.");
          break;
        case "backend_confirm":
          await confirmBackend(projectId);
          newPhase = "backend";
          toast.success("Backend confirmed! AI will generate the backend code.");
          break;
        case "backend":
          await completeProject(projectId);
          newPhase = "complete";
          toast.success("Project complete!");
          break;
        default:
          return;
      }
      setPhase(newPhase);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Phase transition failed");
    } finally {
      setIsTransitioning(false);
    }
  };

  const getActionLabel = () => {
    switch (phase) {
      case "planning":
        return "Confirm Plan";
      case "frontend":
        return "Generate Backend";
      case "backend_confirm":
        return "Confirm Backend";
      case "backend":
        return "Mark Complete";
      case "complete":
        return null;
      default:
        return null;
    }
  };

  const actionLabel = getActionLabel();

  return (
    <div className="flex items-center justify-between px-4 py-2 bg-zinc-900 border-b border-zinc-800">
      {/* Phase steps */}
      <div className="flex items-center gap-1">
        {PHASES.map((p, i) => {
          const Icon = p.icon;
          const isActive = p.key === phase;
          const isDone = i < currentIndex;
          const isFuture = i > currentIndex;

          return (
            <div key={p.key} className="flex items-center">
              {i > 0 && (
                <ChevronRight
                  size={14}
                  className={isDone ? "text-green-500 mx-1" : "text-zinc-600 mx-1"}
                />
              )}
              <div
                className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium ${
                  isActive
                    ? "bg-blue-600/20 text-blue-400 border border-blue-600/30"
                    : isDone
                    ? "text-green-400"
                    : "text-zinc-500"
                }`}
              >
                {isDone ? (
                  <CheckCircle size={12} className="text-green-500" />
                ) : (
                  <Icon size={12} />
                )}
                <span className={isFuture ? "hidden sm:inline" : ""}>{p.label}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Action button */}
      {actionLabel && (
        <button
          onClick={handlePhaseAction}
          disabled={isTransitioning}
          className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md text-xs font-medium text-white transition-colors"
        >
          {isTransitioning ? (
            <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : null}
          {actionLabel}
        </button>
      )}
    </div>
  );
}
