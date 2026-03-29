"use client";

import dynamic from "next/dynamic";
import { useEditorStore } from "../store";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full bg-surface-primary">
      <div className="animate-pulse text-text-muted text-sm">
        Loading editor...
      </div>
    </div>
  ),
});

interface LazyCodeEditorProps {
  containerId: string;
}

export function LazyCodeEditor({ containerId }: LazyCodeEditorProps) {
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const openTabs = useEditorStore((s) => s.openTabs);
  const updateContent = useEditorStore((s) => s.updateContent);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const closeTab = useEditorStore((s) => s.closeTab);

  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  return (
    <div className="flex flex-col h-full bg-surface-primary">
      {/* Tab bar */}
      {openTabs.length > 0 && (
        <div className="flex border-b border-border-default overflow-x-auto">
          {openTabs.map((tab) => (
            <button
              key={tab.path}
              onClick={() => setActiveTab(tab.path)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border-r border-border-default whitespace-nowrap ${
                tab.path === activeTabPath
                  ? "bg-surface-secondary text-text-primary"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              <span>{tab.path.split("/").pop()}</span>
              {tab.isDirty && (
                <span className="w-1.5 h-1.5 rounded-full bg-accent" />
              )}
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.path);
                }}
                className="ml-1 hover:text-danger"
              >
                x
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Editor */}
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
            fontSize: 14,
            wordWrap: "on",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
          }}
        />
      ) : (
        <div className="flex items-center justify-center h-full text-text-muted text-sm">
          Open a file to start editing
        </div>
      )}
    </div>
  );
}
