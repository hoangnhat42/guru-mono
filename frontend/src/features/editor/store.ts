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
