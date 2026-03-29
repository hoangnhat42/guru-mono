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
