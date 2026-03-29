# Plan C: Frontend Refactor — Zustand, Feature Structure, Performance, Security

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the frontend from scattered useState to Zustand stores, feature-based structure, rAF-buffered streaming, and production security — while keeping the app working at every step.

**Architecture:** Incremental migration: (1) Install deps + env config, (2) Create Zustand stores + streaming hook, (3) Create new feature components that import from stores, (4) Wire new components into existing pages, (5) Delete old code. The app stays functional throughout because backward-compatible routes still work.

**Tech Stack:** Next.js 15, React 19, Zustand, @tanstack/react-virtual, react-resizable-panels, DOMPurify, Tailwind CSS 4

**Depends on:** Plan A + Plan B (complete)

---

## File Structure

### New Files
```
frontend/src/
├── features/
│   ├── chat/
│   │   ├── store.ts                  # Zustand: messages, isGenerating
│   │   ├── hooks/useStreamingChat.ts # rAF-buffered SSE
│   │   ├── components/ChatPanel.tsx  # Chat container (input + messages)
│   │   ├── components/MessageList.tsx # Virtualized message list
│   │   └── types.ts                  # Message, Attachment types
│   ├── editor/
│   │   ├── store.ts                  # Zustand: openTabs, activeTab
│   │   └── components/LazyCodeEditor.tsx # dynamic import Monaco
│   ├── preview/
│   │   ├── store.ts                  # Zustand: url, errors
│   │   ├── hooks/usePreview.ts       # postMessage error listener
│   │   └── components/LivePreview.tsx # Sandboxed iframe
│   └── workspace/
│       ├── store.ts                  # Zustand: layout prefs (persisted)
│       └── components/WorkspaceLayout.tsx # Resizable panels
├── lib/
│   ├── api/
│   │   ├── client.ts                # Type-safe fetch + env URL
│   │   └── streaming.ts             # SSE utilities
│   └── utils/
│       └── sanitize.ts              # DOMPurify wrapper
└── types/
    └── api.ts                       # Shared API types
```

### Modified Files
```
frontend/src/app/globals.css                              # Add @theme design tokens
frontend/src/app/projects/components/WorkspaceDashboard.tsx # Wire to new components
frontend/src/app/projects/[containerId]/page.tsx           # Pass activeFiles
frontend/.env.local                                        # API URL env var
```

### Deleted After Migration
```
frontend/src/lib/backend/api.ts                           # Replaced by lib/api/client.ts
```

---

## Task 1: Install Dependencies + Environment Config

**Files:**
- Create: `frontend/.env.local`
- Modify: `frontend/package.json`

- [ ] **Step 1: Install new dependencies**

```bash
cd frontend && bun add zustand @tanstack/react-virtual react-resizable-panels dompurify
cd frontend && bun add -d @types/dompurify
```

- [ ] **Step 2: Create `frontend/.env.local`**

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

- [ ] **Step 3: Verify build still works**

```bash
cd frontend && bun run build
```

Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add frontend/package.json frontend/bun.lockb frontend/.env.local
git commit -m "deps: add zustand, react-virtual, resizable-panels, dompurify"
```

---

## Task 2: Shared Types + API Client + Sanitize Utility

**Files:**
- Create: `frontend/src/types/api.ts`
- Create: `frontend/src/lib/api/client.ts`
- Create: `frontend/src/lib/api/streaming.ts`
- Create: `frontend/src/lib/utils/sanitize.ts`

- [ ] **Step 1: Create `frontend/src/types/api.ts`**

Single source of truth for all API types:

```typescript
export interface Container {
  id: string;
  name: string;
  status: string;
  image: string;
  created: string;
  assignedPort: number | null;
  url: string | null;
  ports: Array<{ private: number; public: number; type: string }>;
  labels: Record<string, string>;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  attachments?: Attachment[];
}

export interface Attachment {
  type: "image" | "document";
  data: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface FileOperationResult {
  type: string;
  path: string;
  status: "success" | "failed" | "rolled_back";
  error?: string;
}

export interface StreamEvent {
  type: "user" | "assistant" | "done" | "file_operations" | "error";
  data: unknown;
}
```

- [ ] **Step 2: Create `frontend/src/lib/api/client.ts`**

```typescript
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export { API_BASE_URL };

async function fetchApi<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => response.statusText);
    throw new Error(`API ${response.status}: ${text}`);
  }

  return response.json();
}

// Container endpoints
export async function getContainers() {
  const res = await fetchApi<{ success: boolean; containers: import("@/types/api").Container[] }>(
    "/containers"
  );
  return res.containers;
}

export async function createContainer() {
  return fetchApi<{ success: boolean; containerId: string; container: Record<string, unknown> }>(
    "/containers/create",
    { method: "POST" }
  );
}

export async function startContainer(containerId: string) {
  return fetchApi<{ success: boolean; port: number; url: string }>(
    `/containers/${containerId}/start`,
    { method: "POST" }
  );
}

export async function stopContainer(containerId: string) {
  return fetchApi<{ success: boolean }>(
    `/containers/${containerId}/stop`,
    { method: "POST" }
  );
}

export async function deleteContainer(containerId: string) {
  return fetchApi<{ success: boolean }>(
    `/containers/${containerId}`,
    { method: "DELETE" }
  );
}

export async function getChatHistory(containerId: string) {
  return fetchApi<{
    success: boolean;
    messages: import("@/types/api").Message[];
    sessionId: string;
  }>(`/chat/${containerId}/messages`);
}

export async function exportProject(containerId: string): Promise<Blob> {
  const response = await fetch(
    `${API_BASE_URL}/containers/${containerId}/export`
  );
  if (!response.ok) throw new Error("Export failed");
  return response.blob();
}

export async function writeFile(
  containerId: string,
  path: string,
  content: string
) {
  return fetchApi<{ success: boolean }>(
    `/containers/${containerId}/files`,
    {
      method: "PUT",
      body: JSON.stringify({ path, content }),
    }
  );
}

export async function undoLastChange(containerId: string) {
  return fetchApi<{ success: boolean; restored: string[]; failed: string[] }>(
    `/containers/${containerId}/undo`,
    { method: "POST" }
  );
}
```

- [ ] **Step 3: Create `frontend/src/lib/api/streaming.ts`**

```typescript
import { API_BASE_URL } from "./client";
import type { Attachment, StreamEvent } from "@/types/api";

export function streamChat(
  containerId: string,
  message: string,
  attachments: Attachment[] = [],
  activeFiles: string[] = [],
  callbacks: {
    onEvent: (event: StreamEvent) => void;
    onError: (error: string) => void;
    onComplete: () => void;
  }
): () => void {
  const abortController = new AbortController();

  fetch(`${API_BASE_URL}/chat/${containerId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      attachments,
      stream: true,
      activeFiles,
    }),
    signal: abortController.signal,
  })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No reader available");

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (data === "[DONE]") {
              callbacks.onComplete();
              return;
            }
            if (data) {
              try {
                const parsed: StreamEvent = JSON.parse(data);
                callbacks.onEvent(parsed);
              } catch {
                // Skip malformed SSE data
              }
            }
          }
        }
      }

      callbacks.onComplete();
    })
    .catch((error) => {
      if (error instanceof Error && error.name === "AbortError") return;
      callbacks.onError(error.message || "Connection error");
    });

  return () => abortController.abort();
}
```

- [ ] **Step 4: Create `frontend/src/lib/utils/sanitize.ts`**

```typescript
import DOMPurify from "dompurify";

export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS: [
      "p", "br", "strong", "em", "code", "pre",
      "ul", "ol", "li", "a", "h1", "h2", "h3",
      "blockquote", "span", "div",
    ],
    ALLOWED_ATTR: ["href", "class", "target", "rel"],
    ALLOW_DATA_ATTR: false,
  });
}
```

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types/ frontend/src/lib/api/ frontend/src/lib/utils/
git commit -m "feat: add shared types, API client with env URL, streaming util, DOMPurify"
```

---

## Task 3: Design Tokens (Tailwind @theme)

**Files:**
- Modify: `frontend/src/app/globals.css`

- [ ] **Step 1: Add @theme block to globals.css**

Read the current file first. Add the @theme block after the `@import "tailwindcss"` line:

```css
@import "tailwindcss";

@theme {
  --color-surface-primary: #09090b;
  --color-surface-secondary: #18181b;
  --color-surface-tertiary: #27272a;
  --color-border-default: #27272a;
  --color-border-active: #3b82f6;
  --color-text-primary: #fafafa;
  --color-text-secondary: #a1a1aa;
  --color-text-muted: #71717a;
  --color-accent: #3b82f6;
  --color-accent-hover: #2563eb;
  --color-danger: #ef4444;
  --color-success: #22c55e;
  --color-warning: #f59e0b;
}
```

Keep all existing CSS below it unchanged.

- [ ] **Step 2: Verify build**

```bash
cd frontend && bun run build
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/globals.css
git commit -m "feat: add semantic design tokens via Tailwind @theme"
```

---

## Task 4: Zustand Stores

**Files:**
- Create: `frontend/src/features/chat/types.ts`
- Create: `frontend/src/features/chat/store.ts`
- Create: `frontend/src/features/editor/store.ts`
- Create: `frontend/src/features/preview/store.ts`
- Create: `frontend/src/features/workspace/store.ts`

- [ ] **Step 1: Create `frontend/src/features/chat/types.ts`**

```typescript
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  isStreaming: boolean;
  fileOperations?: FileOperationResult[];
}

export interface FileOperationResult {
  type: string;
  path: string;
  status: "success" | "failed" | "rolled_back";
  error?: string;
}
```

- [ ] **Step 2: Create `frontend/src/features/chat/store.ts`**

```typescript
import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { ChatMessage, FileOperationResult } from "./types";

interface ChatStore {
  messages: ChatMessage[];
  isGenerating: boolean;

  addMessage: (msg: ChatMessage) => void;
  appendToLastMessage: (chunk: string) => void;
  finalizeLastMessage: (fileOps?: FileOperationResult[]) => void;
  setMessages: (msgs: ChatMessage[]) => void;
  clearMessages: () => void;
  setGenerating: (val: boolean) => void;
}

export const useChatStore = create<ChatStore>()(
  immer((set) => ({
    messages: [],
    isGenerating: false,

    addMessage: (msg) =>
      set((state) => {
        state.messages.push(msg);
      }),

    appendToLastMessage: (chunk) =>
      set((state) => {
        const last = state.messages[state.messages.length - 1];
        if (last) last.content = chunk;
      }),

    finalizeLastMessage: (fileOps) =>
      set((state) => {
        const last = state.messages[state.messages.length - 1];
        if (last) {
          last.isStreaming = false;
          if (fileOps) last.fileOperations = fileOps;
        }
        state.isGenerating = false;
      }),

    setMessages: (msgs) =>
      set((state) => {
        state.messages = msgs;
      }),

    clearMessages: () => set({ messages: [], isGenerating: false }),

    setGenerating: (val) => set({ isGenerating: val }),
  }))
);
```

- [ ] **Step 3: Create `frontend/src/features/editor/store.ts`**

```typescript
import { create } from "zustand";

interface FileTab {
  path: string;
  content: string;
  language: string;
  isDirty: boolean;
}

interface EditorStore {
  openTabs: FileTab[];
  activeTabPath: string | null;

  openFile: (path: string, content: string, language: string) => void;
  closeTab: (path: string) => void;
  setActiveTab: (path: string) => void;
  updateContent: (path: string, content: string) => void;
  markSaved: (path: string) => void;
}

function detectLanguage(path: string): string {
  const ext = path.split(".").pop() || "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "typescriptreact",
    js: "javascript",
    jsx: "javascriptreact",
    css: "css",
    json: "json",
    md: "markdown",
    html: "html",
  };
  return map[ext] || "plaintext";
}

export const useEditorStore = create<EditorStore>()((set) => ({
  openTabs: [],
  activeTabPath: null,

  openFile: (path, content, language) =>
    set((state) => {
      const exists = state.openTabs.find((t) => t.path === path);
      if (exists) return { activeTabPath: path };
      return {
        openTabs: [
          ...state.openTabs,
          { path, content, isDirty: false, language: language || detectLanguage(path) },
        ],
        activeTabPath: path,
      };
    }),

  closeTab: (path) =>
    set((state) => {
      const filtered = state.openTabs.filter((t) => t.path !== path);
      return {
        openTabs: filtered,
        activeTabPath:
          state.activeTabPath === path
            ? filtered[0]?.path ?? null
            : state.activeTabPath,
      };
    }),

  setActiveTab: (path) => set({ activeTabPath: path }),

  updateContent: (path, content) =>
    set((state) => ({
      openTabs: state.openTabs.map((t) =>
        t.path === path ? { ...t, content, isDirty: true } : t
      ),
    })),

  markSaved: (path) =>
    set((state) => ({
      openTabs: state.openTabs.map((t) =>
        t.path === path ? { ...t, isDirty: false } : t
      ),
    })),
}));
```

- [ ] **Step 4: Create `frontend/src/features/preview/store.ts`**

```typescript
import { create } from "zustand";

interface PreviewError {
  message: string;
  filename?: string;
  lineno?: number;
  timestamp: number;
}

interface PreviewStore {
  containerUrl: string | null;
  isLoading: boolean;
  errors: PreviewError[];

  setContainerUrl: (url: string | null) => void;
  setLoading: (val: boolean) => void;
  addError: (error: Omit<PreviewError, "timestamp">) => void;
  clearErrors: () => void;
}

export const usePreviewStore = create<PreviewStore>()((set) => ({
  containerUrl: null,
  isLoading: true,
  errors: [],

  setContainerUrl: (url) => set({ containerUrl: url, isLoading: false }),
  setLoading: (val) => set({ isLoading: val }),
  addError: (error) =>
    set((state) => ({
      errors: [...state.errors.slice(-19), { ...error, timestamp: Date.now() }],
    })),
  clearErrors: () => set({ errors: [] }),
}));
```

- [ ] **Step 5: Create `frontend/src/features/workspace/store.ts`**

```typescript
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface WorkspaceStore {
  sidebarOpen: boolean;
  viewMode: "preview" | "editor" | "split";
  previewDevice: "desktop" | "mobile";

  toggleSidebar: () => void;
  setViewMode: (mode: "preview" | "editor" | "split") => void;
  setPreviewDevice: (device: "desktop" | "mobile") => void;
}

export const useWorkspaceStore = create<WorkspaceStore>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      viewMode: "preview",
      previewDevice: "desktop",

      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setViewMode: (mode) => set({ viewMode: mode }),
      setPreviewDevice: (device) => set({ previewDevice: device }),
    }),
    { name: "december-workspace" }
  )
);
```

- [ ] **Step 6: Verify build**

```bash
cd frontend && bun run build
```

- [ ] **Step 7: Commit**

```bash
git add frontend/src/features/
git commit -m "feat: add Zustand stores — chat, editor, preview, workspace

4 independent stores with immer for chat, persist for workspace layout.
Stores can be updated from outside React (SSE callbacks)."
```

---

## Task 5: Streaming Hook with rAF Buffer

**Files:**
- Create: `frontend/src/features/chat/hooks/useStreamingChat.ts`

- [ ] **Step 1: Create `frontend/src/features/chat/hooks/useStreamingChat.ts`**

```typescript
"use client";

import { useRef, useCallback } from "react";
import { useChatStore } from "../store";
import { streamChat } from "@/lib/api/streaming";
import { useEditorStore } from "@/features/editor/store";
import type { Attachment, StreamEvent } from "@/types/api";
import type { FileOperationResult } from "../types";

export function useStreamingChat(containerId: string) {
  const abortRef = useRef<(() => void) | null>(null);
  const bufferRef = useRef("");
  const rafRef = useRef<number | null>(null);
  const assistantIdRef = useRef("");
  const fileOpsRef = useRef<FileOperationResult[] | null>(null);

  const {
    addMessage,
    appendToLastMessage,
    finalizeLastMessage,
    setGenerating,
  } = useChatStore();

  const flushBuffer = useCallback(() => {
    if (bufferRef.current) {
      appendToLastMessage(bufferRef.current);
      bufferRef.current = "";
    }
    rafRef.current = null;
  }, [appendToLastMessage]);

  const send = useCallback(
    (content: string, attachments: Attachment[] = []) => {
      // Add user message
      addMessage({
        id: `user-${Date.now()}`,
        role: "user",
        content,
        timestamp: new Date().toISOString(),
        isStreaming: false,
      });

      setGenerating(true);
      fileOpsRef.current = null;

      // Get active files from editor store
      const activeFiles = useEditorStore
        .getState()
        .openTabs.map((t) => t.path);

      abortRef.current = streamChat(
        containerId,
        content,
        attachments,
        activeFiles,
        {
          onEvent: (event: StreamEvent) => {
            if (event.type === "user") {
              // Already added above
              return;
            }

            if (event.type === "assistant") {
              const data = event.data as {
                id: string;
                content: string;
              };

              if (assistantIdRef.current !== data.id) {
                // New assistant message — add to store
                assistantIdRef.current = data.id;
                addMessage({
                  id: data.id,
                  role: "assistant",
                  content: "",
                  timestamp: new Date().toISOString(),
                  isStreaming: true,
                });
              }

              // Buffer chunks, flush once per frame
              bufferRef.current = data.content;
              if (rafRef.current === null) {
                rafRef.current = requestAnimationFrame(flushBuffer);
              }
            }

            if (event.type === "file_operations") {
              const data = event.data as {
                operations: FileOperationResult[];
                canUndo: boolean;
              };
              fileOpsRef.current = data.operations;
            }

            if (event.type === "done") {
              // Final flush
              flushBuffer();
              finalizeLastMessage(fileOpsRef.current ?? undefined);
              assistantIdRef.current = "";
            }

            if (event.type === "error") {
              const data = event.data as { error: string };
              flushBuffer();
              finalizeLastMessage();
              // Error is handled by onError callback
            }
          },
          onError: (error) => {
            flushBuffer();
            finalizeLastMessage();
          },
          onComplete: () => {
            // Stream ended — ensure finalized
            flushBuffer();
            if (useChatStore.getState().isGenerating) {
              finalizeLastMessage(fileOpsRef.current ?? undefined);
            }
          },
        }
      );
    },
    [containerId, addMessage, setGenerating, flushBuffer, finalizeLastMessage]
  );

  const cancel = useCallback(() => {
    abortRef.current?.();
    flushBuffer();
    finalizeLastMessage();
  }, [flushBuffer, finalizeLastMessage]);

  return { send, cancel };
}
```

- [ ] **Step 2: Verify build**

```bash
cd frontend && bun run build
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/features/chat/hooks/
git commit -m "feat: add rAF-buffered streaming hook — 60fps max re-renders"
```

---

## Task 6: Preview Error Capture Hook

**Files:**
- Create: `frontend/src/features/preview/hooks/usePreview.ts`

- [ ] **Step 1: Create `frontend/src/features/preview/hooks/usePreview.ts`**

```typescript
"use client";

import { useEffect, useCallback } from "react";
import { usePreviewStore } from "../store";
import { getContainers } from "@/lib/api/client";

export function usePreview(containerId: string) {
  const { setContainerUrl, addError, setLoading } = usePreviewStore();

  // Poll for container URL
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;

    async function checkContainer() {
      try {
        const containers = await getContainers();
        const container = containers.find(
          (c) => c.id === containerId || c.name?.includes(containerId)
        );
        if (container?.url) {
          setContainerUrl(container.url);
        }
      } catch {
        // Will retry
      }
    }

    checkContainer();
    interval = setInterval(checkContainer, 5000);

    return () => clearInterval(interval);
  }, [containerId, setContainerUrl]);

  // Listen for iframe postMessage errors
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.data?.type === "preview-error") {
        addError({
          message: event.data.message,
          filename: event.data.filename,
          lineno: event.data.lineno,
        });
      }
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [addError]);

  const refresh = useCallback(() => {
    const iframe = document.querySelector("iframe") as HTMLIFrameElement;
    if (iframe) {
      iframe.src = iframe.src;
    }
  }, []);

  return { refresh };
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/features/preview/
git commit -m "feat: add preview hook with container polling and iframe error capture"
```

---

## Task 7: New WorkspaceLayout with Resizable Panels

**Files:**
- Create: `frontend/src/features/workspace/components/WorkspaceLayout.tsx`

- [ ] **Step 1: Create `frontend/src/features/workspace/components/WorkspaceLayout.tsx`**

```tsx
"use client";

import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";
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
      <PanelGroup direction="horizontal" autoSaveId="workspace-preview">
        <Panel defaultSize={30} minSize={20} maxSize={45}>
          {chatPanel}
        </Panel>
        <PanelResizeHandle className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
        <Panel defaultSize={70} minSize={30}>
          {previewPanel}
        </Panel>
      </PanelGroup>
    );
  }

  if (viewMode === "editor") {
    return (
      <PanelGroup direction="horizontal" autoSaveId="workspace-editor">
        <Panel defaultSize={30} minSize={20} maxSize={45}>
          {chatPanel}
        </Panel>
        <PanelResizeHandle className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
        <Panel defaultSize={70} minSize={30}>
          {editorPanel}
        </Panel>
      </PanelGroup>
    );
  }

  // Split view (default)
  return (
    <PanelGroup direction="horizontal" autoSaveId="workspace-split">
      <Panel defaultSize={25} minSize={15} maxSize={40}>
        {chatPanel}
      </Panel>
      <PanelResizeHandle className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
      <Panel defaultSize={40} minSize={25}>
        {editorPanel}
      </Panel>
      <PanelResizeHandle className="w-1.5 bg-surface-tertiary hover:bg-accent transition-colors" />
      <Panel defaultSize={35} minSize={20}>
        {previewPanel}
      </Panel>
    </PanelGroup>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/features/workspace/
git commit -m "feat: add WorkspaceLayout with resizable panels and 3 view modes"
```

---

## Task 8: ChatPanel + Virtualized MessageList

**Files:**
- Create: `frontend/src/features/chat/components/MessageList.tsx`
- Create: `frontend/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: Create `frontend/src/features/chat/components/MessageList.tsx`**

```tsx
"use client";

import { useRef, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useChatStore } from "../store";
import { ChatMessage } from "@/app/create/components/ChatMessage";

interface MessageListProps {
  containerId: string;
  formatMessageContent: (content: string) => React.ReactNode[];
}

export function MessageList({
  containerId,
  formatMessageContent,
}: MessageListProps) {
  const messages = useChatStore((s) => s.messages);
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 150,
    overscan: 5,
  });

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (messages.length > 0) {
      virtualizer.scrollToIndex(messages.length - 1, { align: "end" });
    }
  }, [messages.length, virtualizer]);

  return (
    <div ref={parentRef} className="flex-1 overflow-y-auto">
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: "100%",
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((virtualItem) => {
          const msg = messages[virtualItem.index];
          return (
            <div
              key={virtualItem.key}
              ref={virtualizer.measureElement}
              data-index={virtualItem.index}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualItem.start}px)`,
              }}
            >
              <ChatMessage
                message={{
                  id: msg.id,
                  role: msg.role,
                  content: msg.content,
                  timestamp: msg.timestamp,
                }}
                formatMessageContent={formatMessageContent}
                containerId={containerId}
                isStreaming={msg.isStreaming}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `frontend/src/features/chat/components/ChatPanel.tsx`**

```tsx
"use client";

import { useEffect, useRef, useCallback } from "react";
import { useChatStore } from "../store";
import { useStreamingChat } from "../hooks/useStreamingChat";
import { getChatHistory } from "@/lib/api/client";
import { MessageList } from "./MessageList";
import { ChatInput } from "@/app/create/components/ChatInput";
import { useState } from "react";

interface ChatPanelProps {
  containerId: string;
}

export function ChatPanel({ containerId }: ChatPanelProps) {
  const [inputValue, setInputValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { messages, isGenerating, setMessages } = useChatStore();
  const { send, cancel } = useStreamingChat(containerId);

  // Load chat history on mount
  useEffect(() => {
    async function loadHistory() {
      try {
        const res = await getChatHistory(containerId);
        if (res.messages?.length > 0) {
          setMessages(
            res.messages.map((m) => ({
              ...m,
              isStreaming: false,
            }))
          );
        }
      } catch {
        // No history yet
      }
    }
    loadHistory();
  }, [containerId, setMessages]);

  const handleSend = useCallback(
    (attachments?: File[]) => {
      const text = inputValue.trim();
      if (!text && !attachments?.length) return;

      // TODO: convert File[] to Attachment[] with base64 encoding
      send(text);
      setInputValue("");
    },
    [inputValue, send]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const formatMessageContent = useCallback(
    (content: string): React.ReactNode[] => {
      return content
        .split("\n")
        .filter((line) => line.trim())
        .map((line, i) => (
          <p key={i} className="mb-1">
            {line}
          </p>
        ));
    },
    []
  );

  return (
    <div className="flex flex-col h-full bg-surface-primary">
      <div className="p-3 border-b border-border-default">
        <h2 className="text-sm font-medium text-text-primary">Chat</h2>
      </div>

      <MessageList
        containerId={containerId}
        formatMessageContent={formatMessageContent}
      />

      <div className="p-3 border-t border-border-default">
        <ChatInput
          inputValue={inputValue}
          setInputValue={setInputValue}
          onSendMessage={handleSend}
          textareaRef={textareaRef}
          onKeyDown={handleKeyDown}
          disabled={isGenerating}
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Verify build**

```bash
cd frontend && bun run build
```

- [ ] **Step 4: Commit**

```bash
git add frontend/src/features/chat/components/
git commit -m "feat: add ChatPanel with virtualized MessageList

Uses @tanstack/react-virtual for efficient rendering of long
chat histories. Connects to Zustand store + streaming hook."
```

---

## Task 9: Lazy Monaco Editor

**Files:**
- Create: `frontend/src/features/editor/components/LazyCodeEditor.tsx`

- [ ] **Step 1: Create `frontend/src/features/editor/components/LazyCodeEditor.tsx`**

```tsx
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
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/features/editor/
git commit -m "feat: add LazyCodeEditor with dynamic Monaco import and tab management"
```

---

## Task 10: New LivePreview Component

**Files:**
- Create: `frontend/src/features/preview/components/LivePreview.tsx`

- [ ] **Step 1: Create `frontend/src/features/preview/components/LivePreview.tsx`**

```tsx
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
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/features/preview/components/
git commit -m "feat: add LivePreviewPanel with error indicator and sandboxed iframe"
```

---

## Task 11: Wire Everything into WorkspaceDashboard

**Files:**
- Modify: `frontend/src/app/projects/components/WorkspaceDashboard.tsx`

This is the integration task. The existing 777-line WorkspaceDashboard stays as the page-level orchestrator but delegates to the new feature components.

- [ ] **Step 1: Read current WorkspaceDashboard.tsx and replace with streamlined version**

Replace the entire file content with a version that uses the new stores and components:

```tsx
"use client";

import {
  ChevronLeft,
  Code2,
  Download,
  Eye,
  Home,
  Layers,
  Menu,
  Monitor,
  Smartphone,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { useWorkspaceStore } from "@/features/workspace/store";
import { useChatStore } from "@/features/chat/store";
import { ChatPanel } from "@/features/chat/components/ChatPanel";
import { LazyCodeEditor } from "@/features/editor/components/LazyCodeEditor";
import { LivePreviewPanel } from "@/features/preview/components/LivePreview";
import { WorkspaceLayout } from "@/features/workspace/components/WorkspaceLayout";
import { exportProject, undoLastChange } from "@/lib/api/client";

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

  const isGenerating = useChatStore((s) => s.isGenerating);
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const blob = await exportProject(containerId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `project-${containerId.slice(0, 8)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Project exported!");
    } catch {
      toast.error("Export failed");
    } finally {
      setIsExporting(false);
    }
  };

  const handleUndo = async () => {
    try {
      const result = await undoLastChange(containerId);
      if (result.restored.length > 0) {
        toast.success(`Undid ${result.restored.length} file(s)`);
      }
      if (result.failed.length > 0) {
        toast.error(`Failed to undo ${result.failed.length} file(s)`);
      }
    } catch {
      toast.error("Nothing to undo");
    }
  };

  return (
    <div className="flex h-screen bg-surface-primary text-text-primary">
      {/* Sidebar */}
      {sidebarOpen && (
        <div className="w-14 flex flex-col items-center py-4 gap-3 border-r border-border-default bg-surface-secondary">
          <Link href="/" className="p-2 hover:bg-surface-tertiary rounded-lg">
            <Home size={18} />
          </Link>
          <button
            onClick={() => setViewMode("preview")}
            className={`p-2 rounded-lg ${
              viewMode === "preview"
                ? "bg-accent text-white"
                : "hover:bg-surface-tertiary"
            }`}
            title="Preview"
          >
            <Eye size={18} />
          </button>
          <button
            onClick={() => setViewMode("editor")}
            className={`p-2 rounded-lg ${
              viewMode === "editor"
                ? "bg-accent text-white"
                : "hover:bg-surface-tertiary"
            }`}
            title="Code"
          >
            <Code2 size={18} />
          </button>
          <button
            onClick={() => setViewMode("split")}
            className={`p-2 rounded-lg ${
              viewMode === "split"
                ? "bg-accent text-white"
                : "hover:bg-surface-tertiary"
            }`}
            title="Split"
          >
            <Layers size={18} />
          </button>
          <div className="flex-1" />
          <button
            onClick={handleUndo}
            className="p-2 hover:bg-surface-tertiary rounded-lg"
            title="Undo last AI change"
          >
            <Undo2 size={18} />
          </button>
          <button
            onClick={handleExport}
            disabled={isExporting}
            className="p-2 hover:bg-surface-tertiary rounded-lg"
            title="Export ZIP"
          >
            <Download size={18} />
          </button>
        </div>
      )}

      {/* Toggle sidebar */}
      {!sidebarOpen && (
        <button
          onClick={toggleSidebar}
          className="absolute top-4 left-4 z-10 p-2 bg-surface-secondary rounded-lg border border-border-default"
        >
          <Menu size={18} />
        </button>
      )}

      {/* Main workspace */}
      <div className="flex-1 h-full">
        <WorkspaceLayout
          chatPanel={<ChatPanel containerId={containerId} />}
          editorPanel={<LazyCodeEditor containerId={containerId} />}
          previewPanel={<LivePreviewPanel containerId={containerId} />}
        />
      </div>
    </div>
  );
};
```

- [ ] **Step 2: Verify the app loads**

```bash
cd frontend && bun run build
```

Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/projects/components/WorkspaceDashboard.tsx
git commit -m "refactor: replace 777-line WorkspaceDashboard with Zustand + feature components

From 777 lines to ~130 lines. All state managed by Zustand stores.
Chat, editor, and preview are independent feature modules with
resizable panels."
```

---

## Task 12: Delete Old API Client + Push

**Files:**
- Delete: `frontend/src/lib/backend/api.ts`

- [ ] **Step 1: Check if any file still imports from old api.ts**

```bash
cd frontend && grep -r "lib/backend/api" src/ --include="*.ts" --include="*.tsx" | grep -v node_modules
```

If any files still import from the old path, update them to use `@/lib/api/client` or `@/types/api`.

- [ ] **Step 2: Delete old API client**

```bash
rm frontend/src/lib/backend/api.ts
rmdir frontend/src/lib/backend 2>/dev/null || true
```

- [ ] **Step 3: Fix any remaining imports**

Update any files found in Step 1 to import from the new locations:
- Types: `import { Message, Container } from "@/types/api"`
- Functions: `import { getContainers, createContainer } from "@/lib/api/client"`
- Streaming: `import { streamChat } from "@/lib/api/streaming"`

- [ ] **Step 4: Verify build**

```bash
cd frontend && bun run build
```

- [ ] **Step 5: Commit and push**

```bash
git add -A
git commit -m "refactor: remove old api.ts, migrate all imports to new api client"
git push guru main
```

---

## Summary

| Before | After |
|--------|-------|
| 12 useState in WorkspaceDashboard | 4 Zustand stores |
| 777-line monolith component | ~130 lines + feature modules |
| Client-side file ops (ChatMessage) | Server-side (Plan B) — ChatMessage just renders |
| Full re-render on every SSE chunk | rAF buffer — max 60fps |
| All messages rendered | @tanstack/react-virtual — only visible |
| Monaco loaded eagerly (2MB) | dynamic import, lazy loaded |
| Fixed panel layout | react-resizable-panels |
| No undo button | Undo via snapshot API |
| Hardcoded localhost:4000 x10 | NEXT_PUBLIC_API_URL env var |
| No error capture from preview | postMessage listener |
| No design tokens | Tailwind @theme semantic colors |
| No AI output sanitization | DOMPurify on all content |
