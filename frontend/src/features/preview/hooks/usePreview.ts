"use client";

import { useEffect, useCallback, useRef } from "react";
import { usePreviewStore } from "../store";
import { API_BASE_URL, getBuildStatus } from "@/lib/api/client";

export function usePreview(containerId: string) {
  const { setContainerUrl, addError, setLoading } = usePreviewStore();
  const lastBuildStatus = useRef<string>("");

  // Poll for build status and auto-refresh preview when build completes
  useEffect(() => {
    const previewUrl = `${API_BASE_URL}/preview/${containerId}`;

    async function checkBuild() {
      try {
        const status = await getBuildStatus(containerId);
        const prev = lastBuildStatus.current;
        lastBuildStatus.current = status.buildStatus;

        if (status.buildStatus === "ready") {
          setLoading(false);

          // If status just changed to ready (rebuild completed), force iframe refresh
          if (prev && prev !== "ready") {
            // Add cache-busting timestamp to force reload
            setContainerUrl(`${previewUrl}?t=${Date.now()}`);
          } else {
            setContainerUrl(previewUrl);
          }
        } else {
          setLoading(true);
          setContainerUrl(previewUrl); // Shows building spinner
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
    const previewUrl = `${API_BASE_URL}/preview/${containerId}?t=${Date.now()}`;
    setContainerUrl(previewUrl);
  }, [containerId, setContainerUrl]);

  return { refresh };
}
