import { create } from "zustand";

interface PreviewError {
  message: string;
  filename?: string;
  lineno?: number;
  timestamp: number;
}

interface ApiError {
  method: string;
  url: string;
  status: number;
  error: string;
  timestamp: number;
}

interface PreviewStore {
  containerUrl: string | null;
  isLoading: boolean;
  buildStatus: string;
  buildError: string | null;
  errors: PreviewError[];
  apiErrors: ApiError[];

  setContainerUrl: (url: string | null) => void;
  setLoading: (val: boolean) => void;
  setBuildStatus: (status: string) => void;
  setBuildError: (error: string | null) => void;
  addError: (error: Omit<PreviewError, "timestamp">) => void;
  addApiError: (error: Omit<ApiError, "timestamp">) => void;
  clearErrors: () => void;
}

export const usePreviewStore = create<PreviewStore>()((set) => ({
  containerUrl: null,
  isLoading: true,
  buildStatus: "pending",
  buildError: null,
  errors: [],
  apiErrors: [],

  setContainerUrl: (url) => set({ containerUrl: url, isLoading: false }),
  setLoading: (val) => set({ isLoading: val }),
  setBuildStatus: (status) => set({ buildStatus: status }),
  setBuildError: (error) => set({ buildError: error }),
  addError: (error) =>
    set((state) => ({
      errors: [...state.errors.slice(-19), { ...error, timestamp: Date.now() }],
    })),
  addApiError: (error) =>
    set((state) => ({
      apiErrors: [...state.apiErrors.slice(-9), { ...error, timestamp: Date.now() }],
    })),
  clearErrors: () => set({ errors: [], apiErrors: [] }),
}));
