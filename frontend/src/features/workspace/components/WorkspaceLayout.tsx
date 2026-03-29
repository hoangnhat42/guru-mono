"use client";

import { useWorkspaceStore } from "../store";
import { useState, useRef, useCallback, useEffect } from "react";

interface WorkspaceLayoutProps {
  chatPanel: React.ReactNode;
  editorPanel: React.ReactNode;
  previewPanel: React.ReactNode;
}

export function WorkspaceLayout({
  chatPanel,
  editorPanel,
  previewPanel,
}: WorkspaceLayoutProps) {
  const viewMode = useWorkspaceStore((s) => s.viewMode);
  const [chatWidth, setChatWidth] = useState(350);
  const isDragging = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, []);

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!isDragging.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const newWidth = Math.max(250, Math.min(600, e.clientX - rect.left));
      setChatWidth(newWidth);
    }

    function handleMouseUp() {
      isDragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const rightPanel =
    viewMode === "editor"
      ? editorPanel
      : viewMode === "split"
      ? (
          <div className="flex h-full">
            <div className="flex-1 h-full border-r border-zinc-800">
              {editorPanel}
            </div>
            <div className="flex-1 h-full">{previewPanel}</div>
          </div>
        )
      : previewPanel;

  return (
    <div ref={containerRef} className="flex h-full">
      {/* Chat panel — fixed width, resizable */}
      <div style={{ width: chatWidth, minWidth: 250 }} className="h-full shrink-0">
        {chatPanel}
      </div>

      {/* Resize handle */}
      <div
        onMouseDown={handleMouseDown}
        className="w-1 bg-zinc-800 hover:bg-blue-500 cursor-col-resize shrink-0 transition-colors"
      />

      {/* Right panel */}
      <div className="flex-1 h-full min-w-0">{rightPanel}</div>
    </div>
  );
}
