"use client";

import { Group, Panel, Separator } from "react-resizable-panels";
import { useWorkspaceStore } from "../store";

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

  if (viewMode === "preview") {
    return (
      <Group orientation="horizontal" id="workspace-preview">
        <Panel defaultSize={30} minSize={20} maxSize={45}>
          {chatPanel}
        </Panel>
        <Separator className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
        <Panel defaultSize={70} minSize={30}>
          {previewPanel}
        </Panel>
      </Group>
    );
  }

  if (viewMode === "editor") {
    return (
      <Group orientation="horizontal" id="workspace-editor">
        <Panel defaultSize={30} minSize={20} maxSize={45}>
          {chatPanel}
        </Panel>
        <Separator className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
        <Panel defaultSize={70} minSize={30}>
          {editorPanel}
        </Panel>
      </Group>
    );
  }

  // Split view (default)
  return (
    <Group orientation="horizontal" id="workspace-split">
      <Panel defaultSize={25} minSize={15} maxSize={40}>
        {chatPanel}
      </Panel>
      <Separator className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
      <Panel defaultSize={40} minSize={25}>
        {editorPanel}
      </Panel>
      <Separator className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
      <Panel defaultSize={35} minSize={20}>
        {previewPanel}
      </Panel>
    </Group>
  );
}
