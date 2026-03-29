"use client";

import { useEffect, useCallback } from "react";
import { usePreviewStore } from "../store";
import { getBuildStatus } from "@/lib/api/client";

export function usePreview(containerId: string) {
  const { setContainerUrl, addError, setLoading } = usePreviewStore();

  // Poll for build status and set preview URL
  useEffect(() => {
    const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

    async function checkBuild() {
      try {
        const status = await getBuildStatus(containerId);
        if (status.buildStatus === "ready") {
          setContainerUrl(`${API_URL}/preview/${containerId}`);
          setLoading(false);
        } else {
          setContainerUrl(`${API_URL}/preview/${containerId}`);
          setLoading(true);
        }
      } catch {
        // Will retry
      }
    }

    checkBuild();
    const interval = setInterval(checkBuild, 3000);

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
    const iframe = document.querySelector("iframe") as HTMLIFrameElement;
    if (iframe) {
      iframe.src = iframe.src;
    }
  }, []);

  return { refresh };
}
