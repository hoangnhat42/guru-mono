"use client";

import dynamic from "next/dynamic";
import { useEditorStore } from "../store";
import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { ChevronRight, ChevronDown, FileText, Folder, FolderOpen, Save } from "lucide-react";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full bg-zinc-950">
      <div className="animate-pulse text-zinc-500 text-sm">Loading editor...</div>
    </div>
  ),
});

interface FileNode {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: FileNode[];
}

interface LazyCodeEditorProps {
  containerId: string;
}

export function LazyCodeEditor({ containerId }: LazyCodeEditorProps) {
  const { openTabs, activeTabPath, openFile, updateContent, setActiveTab, closeTab, markSaved } = useEditorStore();
  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set(["src", "src/app"]));
  const [isSaving, setIsSaving] = useState(false);

  // Load file tree
  useEffect(() => {
    async function loadTree() {
      try {
        const res = await fetch(`${API_BASE_URL}/containers/${containerId}/file-tree`);
        const data = await res.json();
        setFileTree(data.fileTree || []);
      } catch {}
    }
    loadTree();
    const interval = setInterval(loadTree, 10000); // Refresh every 10s
    return () => clearInterval(interval);
  }, [containerId]);

  // Open file
  async function handleFileClick(node: FileNode) {
    if (node.type === "directory") {
      setExpandedDirs((prev) => {
        const next = new Set(prev);
        next.has(node.path) ? next.delete(node.path) : next.add(node.path);
        return next;
      });
      return;
    }

    // Check if already open
    if (openTabs.find((t) => t.path === node.path)) {
      setActiveTab(node.path);
      return;
    }

    try {
      const res = await fetch(
        `${API_BASE_URL}/containers/${containerId}/file?path=${encodeURIComponent(node.path)}`
      );
      const data = await res.json();
      const ext = node.name.split(".").pop() || "";
      const langMap: Record<string, string> = {
        ts: "typescript", tsx: "typescriptreact", js: "javascript", jsx: "javascriptreact",
        css: "css", json: "json", md: "markdown", html: "html",
      };
      openFile(node.path, data.content || "", langMap[ext] || "plaintext");
    } catch {
      console.error("Failed to load file:", node.path);
    }
  }

  // Save file
  async function handleSave() {
    const tab = openTabs.find((t) => t.path === activeTabPath);
    if (!tab || !tab.isDirty) return;
    setIsSaving(true);
    try {
      await fetch(`${API_BASE_URL}/containers/${containerId}/files`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: tab.path, content: tab.content }),
      });
      markSaved(tab.path);
    } catch {
      console.error("Save failed");
    } finally {
      setIsSaving(false);
    }
  }

  // Ctrl+S shortcut
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  return (
    <div className="flex h-full bg-zinc-950">
      {/* File tree sidebar */}
      <div className="w-56 shrink-0 border-r border-zinc-800 overflow-y-auto">
        <div className="px-3 py-2 text-xs font-medium text-zinc-500 uppercase tracking-wider">
          Files
        </div>
        <FileTreeView
          nodes={fileTree}
          expandedDirs={expandedDirs}
          activeFile={activeTabPath}
          onFileClick={handleFileClick}
        />
      </div>

      {/* Editor area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Tab bar */}
        {openTabs.length > 0 && (
          <div className="shrink-0 flex items-center border-b border-zinc-800">
            <div className="flex-1 flex overflow-x-auto">
              {openTabs.map((tab) => (
                <button
                  key={tab.path}
                  onClick={() => setActiveTab(tab.path)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border-r border-zinc-800 whitespace-nowrap ${
                    tab.path === activeTabPath
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <span>{tab.path.split("/").pop()}</span>
                  {tab.isDirty && <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />}
                  <span
                    onClick={(e) => { e.stopPropagation(); closeTab(tab.path); }}
                    className="ml-1 hover:text-red-400"
                  >
                    ×
                  </span>
                </button>
              ))}
            </div>
            {activeTab?.isDirty && (
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="px-2 py-1 mx-1 text-xs text-zinc-400 hover:text-white flex items-center gap-1"
              >
                <Save size={12} />
                {isSaving ? "Saving..." : "Save"}
              </button>
            )}
          </div>
        )}

        {/* Monaco */}
        {activeTab ? (
          <MonacoEditor
            height="100%"
            language={activeTab.language}
            value={activeTab.content}
            theme="vs-dark"
            onChange={(value) => {
              if (value !== undefined && activeTabPath) {
                updateContent(activeTabPath, value);
              }
            }}
            options={{
              minimap: { enabled: false },
              fontSize: 13,
              wordWrap: "on",
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
            }}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-zinc-600 text-sm">
            Select a file from the tree to start editing
          </div>
        )}
      </div>
    </div>
  );
}

// File tree recursive component
function FileTreeView({
  nodes,
  expandedDirs,
  activeFile,
  onFileClick,
  depth = 0,
}: {
  nodes: FileNode[];
  expandedDirs: Set<string>;
  activeFile: string | null;
  onFileClick: (node: FileNode) => void;
  depth?: number;
}) {
  // Filter out non-essential files at root level
  const filtered = nodes.filter((n) => {
    if (depth === 0 && n.type === "file") {
      return !["bun.lock", "next-env.d.ts", "package.json", "postcss.config.mjs", "tsconfig.json", "next.config.ts"].includes(n.name);
    }
    return true;
  });

  return (
    <div>
      {filtered.map((node) => {
        const isDir = node.type === "directory";
        const isExpanded = expandedDirs.has(node.path);
        const isActive = node.path === activeFile;

        return (
          <div key={node.path}>
            <button
              onClick={() => onFileClick(node)}
              className={`w-full flex items-center gap-1 px-2 py-1 text-xs hover:bg-zinc-800 transition-colors ${
                isActive ? "bg-zinc-800 text-white" : "text-zinc-400"
              }`}
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
            >
              {isDir ? (
                <>
                  {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  {isExpanded ? <FolderOpen size={12} className="text-blue-400" /> : <Folder size={12} className="text-blue-400" />}
                </>
              ) : (
                <>
                  <span className="w-3" />
                  <FileText size={12} className="text-zinc-500" />
                </>
              )}
              <span className="truncate">{node.name}</span>
            </button>
            {isDir && isExpanded && node.children && (
              <FileTreeView
                nodes={node.children}
                expandedDirs={expandedDirs}
                activeFile={activeFile}
                onFileClick={onFileClick}
                depth={depth + 1}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
