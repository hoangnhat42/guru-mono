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
