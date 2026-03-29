"use client";

import { useEffect, useCallback, useRef } from "react";
import { usePreviewStore } from "../store";
import { API_BASE_URL, getBuildStatus } from "@/lib/api/client";

export function usePreview(containerId: string) {
  const { setContainerUrl, addError, setLoading } = usePreviewStore();
  const lastUpdatedAt = useRef<string>("");

  // Poll build status — auto-refresh preview when updatedAt changes
  useEffect(() => {
    const previewUrl = `${API_BASE_URL}/preview/${containerId}`;

    async function checkBuild() {
      try {
        const status = await getBuildStatus(containerId);

        if (status.buildStatus === "ready") {
          setLoading(false);
          const updatedAt = (status as any).updatedAt || "";

          // Refresh iframe if updatedAt changed (new build completed)
          if (updatedAt !== lastUpdatedAt.current) {
            lastUpdatedAt.current = updatedAt;
            setContainerUrl(`${previewUrl}?v=${encodeURIComponent(updatedAt)}`);
          }
        } else {
          setLoading(true);
          // Don't change URL during build — keep showing last good version
        }
      } catch {
        // Will retry
      }
    }

    checkBuild();
    const interval = setInterval(checkBuild, 2000); // Poll every 2s for faster feedback
    return () => clearInterval(interval);
  }, [containerId, setContainerUrl, setLoading]);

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
    setContainerUrl(
      `${API_BASE_URL}/preview/${containerId}?v=${Date.now()}`
    );
  }, [containerId, setContainerUrl]);

  return { refresh };
}
