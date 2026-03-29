import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { ChatMessage, FileOperationResult } from "./types";

interface ChatStore {
  messages: ChatMessage[];
  isGenerating: boolean;
  pendingFixMessage: string | null;

  addMessage: (msg: ChatMessage) => void;
  appendToLastMessage: (chunk: string) => void;
  finalizeLastMessage: (fileOps?: FileOperationResult[]) => void;
  setMessages: (msgs: ChatMessage[]) => void;
  clearMessages: () => void;
  setGenerating: (val: boolean) => void;
  setPendingFixMessage: (msg: string | null) => void;
}

export const useChatStore = create<ChatStore>()(
  immer((set) => ({
    messages: [],
    isGenerating: false,
    pendingFixMessage: null,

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

    clearMessages: () => set({ messages: [], isGenerating: false, pendingFixMessage: null }),

    setGenerating: (val) => set({ isGenerating: val }),

    setPendingFixMessage: (msg) => set({ pendingFixMessage: msg }),
  }))
);
