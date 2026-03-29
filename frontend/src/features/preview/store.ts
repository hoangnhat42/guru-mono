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
