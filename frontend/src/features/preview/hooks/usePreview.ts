"use client";

import { useEffect, useCallback, useRef } from "react";
import { usePreviewStore } from "../store";
import { API_BASE_URL, getBuildStatus } from "@/lib/api/client";

export function usePreview(containerId: string) {
  const { setContainerUrl, addError, setLoading, setBuildStatus, setBuildError } =
    usePreviewStore();
  const lastUpdatedAt = useRef<string>("");

  useEffect(() => {
    const previewUrl = `${API_BASE_URL}/preview/${containerId}`;

    async function checkBuild() {
      try {
        const status = await getBuildStatus(containerId);
        setBuildStatus(status.buildStatus);
        setBuildError((status as any).buildError || null);

        if (status.buildStatus === "ready") {
          setLoading(false);
          const updatedAt = status.updatedAt || "";
          if (updatedAt !== lastUpdatedAt.current) {
            lastUpdatedAt.current = updatedAt;
            const newUrl = `${previewUrl}?v=${encodeURIComponent(updatedAt)}`;
            setContainerUrl(newUrl);
            // Also force iframe reload for stubborn caching
            setTimeout(() => {
              const iframe = document.querySelector('iframe[title="Live Preview"]') as HTMLIFrameElement;
              if (iframe && iframe.src !== newUrl) {
                iframe.src = newUrl;
              }
            }, 500);
          }
        } else if (status.buildStatus === "error") {
          setLoading(false);
          // Still show last good build if available
          if (!lastUpdatedAt.current) {
            setContainerUrl(null);
          }
        } else {
          setLoading(true);
        }
      } catch {
        // Will retry
      }
    }

    checkBuild();
    const interval = setInterval(checkBuild, 2000);
    return () => clearInterval(interval);
  }, [containerId, setContainerUrl, setLoading, setBuildStatus, setBuildError]);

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
