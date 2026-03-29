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
