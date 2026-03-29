"use client";

import { usePreviewStore } from "../store";
import { usePreview } from "../hooks/usePreview";
import { RefreshCw, AlertTriangle, Loader2 } from "lucide-react";
import { useState } from "react";

interface LivePreviewProps {
  containerId: string;
}

export function LivePreviewPanel({ containerId }: LivePreviewProps) {
  const containerUrl = usePreviewStore((s) => s.containerUrl);
  const isLoading = usePreviewStore((s) => s.isLoading);
  const buildStatus = usePreviewStore((s) => s.buildStatus);
  const buildError = usePreviewStore((s) => s.buildError);
  const errors = usePreviewStore((s) => s.errors);
  const { refresh } = usePreview(containerId);
  const [showConsole, setShowConsole] = useState(false);

  const hasErrors = buildError || errors.length > 0;

  return (
    <div className="flex flex-col h-full bg-zinc-950">
      {/* Toolbar */}
      <div className="shrink-0 flex items-center justify-between px-3 py-2 border-b border-zinc-800">
        <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-500">Preview</span>
          {buildStatus === "building" && (
            <span className="flex items-center gap-1 text-xs text-yellow-400">
              <Loader2 size={12} className="animate-spin" />
              Building...
            </span>
          )}
          {buildStatus === "error" && (
            <span className="flex items-center gap-1 text-xs text-red-400">
              <AlertTriangle size={12} />
              Build Error
            </span>
          )}
          {buildStatus === "ready" && (
            <span className="text-xs text-green-400">Ready</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {hasErrors && (
            <button
              onClick={() => setShowConsole(!showConsole)}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors ${
                showConsole
                  ? "bg-red-500/20 text-red-400"
                  : "text-red-400 hover:bg-zinc-800"
              }`}
            >
              <AlertTriangle size={12} />
              {buildError ? "Build Error" : `${errors.length} error${errors.length > 1 ? "s" : ""}`}
            </button>
          )}
          <button
            onClick={refresh}
            className="p-1 text-zinc-500 hover:text-white rounded hover:bg-zinc-800 transition-colors"
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Build error panel */}
      {showConsole && buildError && (
        <div className="shrink-0 max-h-48 overflow-y-auto bg-red-950/30 border-b border-red-500/20 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-red-400">Build Error</span>
            <button
              onClick={() => setShowConsole(false)}
              className="text-xs text-zinc-500 hover:text-white"
            >
              Close
            </button>
          </div>
          <pre className="text-xs text-red-300 font-mono whitespace-pre-wrap break-words">
            {buildError}
          </pre>
        </div>
      )}

      {/* Runtime errors panel */}
      {showConsole && errors.length > 0 && !buildError && (
        <div className="shrink-0 max-h-48 overflow-y-auto bg-red-950/30 border-b border-red-500/20 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-red-400">Console Errors</span>
            <button
              onClick={() => setShowConsole(false)}
              className="text-xs text-zinc-500 hover:text-white"
            >
              Close
            </button>
          </div>
          {errors.map((err, i) => (
            <div key={i} className="text-xs text-red-300 font-mono mb-1">
              {err.filename && <span className="text-zinc-500">{err.filename}:{err.lineno} </span>}
              {err.message}
            </div>
          ))}
        </div>
      )}

      {/* iframe / loading / error states */}
      <div className="flex-1 relative min-h-0">
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-zinc-900">
            <div className="text-center">
              <Loader2 size={24} className="animate-spin text-blue-500 mx-auto mb-2" />
              <div className="text-zinc-400 text-sm">Building project...</div>
            </div>
          </div>
        )}

        {!isLoading && buildStatus === "error" && !containerUrl && (
          <div className="absolute inset-0 flex items-center justify-center bg-zinc-900">
            <div className="text-center max-w-md px-4">
              <AlertTriangle size={32} className="text-red-400 mx-auto mb-3" />
              <h3 className="text-white font-medium mb-2">Build Failed</h3>
              <p className="text-zinc-400 text-sm mb-3">
                The generated code has errors. Click "Build Error" above to see details.
              </p>
              {buildError && (
                <pre className="text-left text-xs text-red-300 font-mono bg-zinc-800 rounded-lg p-3 max-h-32 overflow-y-auto whitespace-pre-wrap">
                  {buildError.slice(0, 500)}
                </pre>
              )}
            </div>
          </div>
        )}

        {containerUrl && (
          <iframe
            src={containerUrl}
            className="w-full h-full border-0 bg-white"
            title="Live Preview"
            allow="cross-origin-isolated"
          />
        )}
      </div>
    </div>
  );
}
