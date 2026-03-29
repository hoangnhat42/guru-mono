"use client";

import { usePreviewStore } from "../store";
import { usePreview } from "../hooks/usePreview";
import { useChatStore } from "@/features/chat/store";
import { RefreshCw, AlertTriangle, Loader2, Wand2, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "react-hot-toast";

interface LivePreviewProps {
  containerId: string;
  onSendMessage?: (text: string) => void;
}

export function LivePreviewPanel({ containerId, onSendMessage }: LivePreviewProps) {
  const containerUrl = usePreviewStore((s) => s.containerUrl);
  const isLoading = usePreviewStore((s) => s.isLoading);
  const buildStatus = usePreviewStore((s) => s.buildStatus);
  const buildError = usePreviewStore((s) => s.buildError);
  const errors = usePreviewStore((s) => s.errors);
  const { refresh } = usePreview(containerId);

  const handleAskGuruFix = () => {
    const errorMsg = buildError || errors.map((e) => e.message).join("\n");
    const prompt = `Build Error - please fix this:\n\n${errorMsg}`;
    // Copy to clipboard and notify user to paste in chat
    navigator.clipboard.writeText(prompt);
    toast.success("Error copied! Paste in chat and send to fix.", { duration: 3000 });
  };

  const handleCopyError = () => {
    const errorMsg = buildError || errors.map((e) => e.message).join("\n");
    navigator.clipboard.writeText(errorMsg);
    toast.success("Error copied to clipboard");
  };

  const hasError = buildStatus === "error" && buildError;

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
          {buildStatus === "ready" && !buildError && (
            <span className="text-xs text-green-400">Ready</span>
          )}
        </div>
        <button
          onClick={refresh}
          className="p-1 text-zinc-500 hover:text-white rounded hover:bg-zinc-800 transition-colors"
          title="Refresh"
        >
          <RefreshCw size={14} />
        </button>
      </div>

      {/* Main area */}
      <div className="flex-1 relative min-h-0">
        {/* Loading state */}
        {isLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-zinc-900">
            <div className="text-center">
              <Loader2 size={24} className="animate-spin text-blue-500 mx-auto mb-2" />
              <div className="text-zinc-400 text-sm">Building project...</div>
            </div>
          </div>
        )}

        {/* Error overlay — on top of iframe */}
        {hasError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-zinc-950/90 backdrop-blur-sm">
            <div className="max-w-lg w-full mx-4">
              <div className="bg-zinc-900 border border-red-500/30 rounded-xl overflow-hidden">
                {/* Error header */}
                <div className="flex items-center gap-2 px-4 py-3 bg-red-500/10 border-b border-red-500/20">
                  <AlertTriangle size={16} className="text-red-400" />
                  <span className="text-sm font-medium text-red-400">Build Failed</span>
                </div>

                {/* Error message */}
                <div className="p-4 max-h-64 overflow-y-auto">
                  <pre className="text-xs text-red-300 font-mono whitespace-pre-wrap break-words leading-relaxed">
                    {buildError}
                  </pre>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 px-4 py-3 border-t border-zinc-800 bg-zinc-900/50">
                  <button
                    onClick={handleAskGuruFix}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-sm font-medium text-white transition-colors"
                  >
                    <Wand2 size={14} />
                    Ask Guru Fix
                  </button>
                  <button
                    onClick={handleCopyError}
                    className="flex items-center gap-2 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-xs text-zinc-400 hover:text-white transition-colors"
                  >
                    <Copy size={12} />
                    Copy Error
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* iframe */}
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
