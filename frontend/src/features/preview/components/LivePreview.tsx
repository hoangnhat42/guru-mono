"use client";

import { usePreviewStore } from "../store";
import { usePreview } from "../hooks/usePreview";
import { RefreshCw, AlertTriangle } from "lucide-react";

interface LivePreviewProps {
  containerId: string;
}

export function LivePreviewPanel({ containerId }: LivePreviewProps) {
  const containerUrl = usePreviewStore((s) => s.containerUrl);
  const isLoading = usePreviewStore((s) => s.isLoading);
  const errors = usePreviewStore((s) => s.errors);
  const { refresh } = usePreview(containerId);

  return (
    <div className="flex flex-col h-full bg-surface-primary">
      {/* Toolbar */}
      <div className="flex items-center justify-between p-2 border-b border-border-default">
        <span className="text-xs text-text-muted">Preview</span>
        <div className="flex items-center gap-2">
          {errors.length > 0 && (
            <span className="flex items-center gap-1 text-xs text-danger">
              <AlertTriangle size={12} />
              {errors.length} error{errors.length > 1 ? "s" : ""}
            </span>
          )}
          <button
            onClick={refresh}
            className="p-1 text-text-muted hover:text-text-primary"
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* iframe */}
      <div className="flex-1 relative">
        {isLoading && !containerUrl && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface-secondary">
            <div className="text-text-muted text-sm animate-pulse">
              Waiting for container...
            </div>
          </div>
        )}
        {containerUrl && (
          <iframe
            src={containerUrl}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            className="w-full h-full border-0 bg-white"
            title="Live Preview"
          />
        )}
      </div>
    </div>
  );
}
